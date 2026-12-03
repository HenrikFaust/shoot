/**
 * Accounts, friends, who is online and invites (Supabase).
 *
 * - Sign up with a name and a password; friends find you by that name.
 * - Friend requests live in the database (table `friendships`).
 * - Who is online, and in whose party, is Realtime Presence on one shared "lobby" channel.
 * - Invites and the party lobby itself are Realtime broadcasts; the match then runs
 *   directly between the phones (see link.ts).
 */
import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import type { Room } from './link';

export interface Friend {
  id: string;
  name: string;
  /** accepted = friends; incoming = they asked you; outgoing = you asked them */
  status: 'accepted' | 'incoming' | 'outgoing';
  online: boolean;
  /** host id of the party they are in */
  party: string | null;
  inMatch: boolean;
}

interface Presence {
  name: string;
  party: string | null;
  inMatch: boolean;
}

const NAME_RE = /^[A-Za-z0-9_]{3,14}$/;
/** names become placeholder addresses; no mail is ever sent (e-mail confirmation is off) */
const emailOf = (name: string) => `${name.toLowerCase()}@players.example.com`;

/** Supabase Realtime broadcast as a party room. */
class SupabaseRoom implements Room {
  private ch: RealtimeChannel;
  private ready = false;
  private queue: { to: string; data: unknown }[] = [];
  onMessage: (from: string, data: unknown) => void = () => {};

  constructor(client: SupabaseClient, hostId: string, readonly me: string) {
    this.ch = client.channel(`party-${hostId}`, { config: { broadcast: { self: false } } });
    this.ch.on('broadcast', { event: 'm' }, ({ payload }) => {
      const { from, to, data } = payload as { from: string; to: string; data: unknown };
      if (from !== this.me && (to === '*' || to === this.me)) this.onMessage(from, data);
    });
    this.ch.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      this.ready = true;
      for (const q of this.queue.splice(0)) this.send(q.to, q.data);
    });
  }

  send(to: string, data: unknown): void {
    if (!this.ready) {
      this.queue.push({ to, data });
      return;
    }
    void this.ch.send({ type: 'broadcast', event: 'm', payload: { from: this.me, to, data } });
  }

  close(): void {
    void this.ch.unsubscribe();
  }
}

export class Social {
  readonly client: SupabaseClient | null;
  user: { id: string; name: string } | null = null;
  friends: Friend[] = [];
  private lobby: RealtimeChannel | null = null;
  private online = new Map<string, Presence>();
  private me: Presence = { name: '', party: null, inMatch: false };
  /** friends list or online states changed */
  onChange: () => void = () => {};
  /** a friend invites you into their party */
  onInvite: (from: { id: string; name: string }, partyHost: string) => void = () => {};

  constructor() {
    this.client = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true } }) : null;
  }

  get enabled(): boolean {
    return !!this.client;
  }

  /** Pick up a saved login. */
  async init(): Promise<void> {
    if (!this.client) return;
    const { data } = await this.client.auth.getSession();
    if (data.session) await this.loggedIn(data.session.user.id);
  }

  /** Returns an error text, or null when it worked. */
  async signUp(name: string, password: string): Promise<string | null> {
    if (!this.client) return 'Online play is not set up';
    name = name.trim();
    if (!NAME_RE.test(name)) return 'Name: 3-14 letters, numbers or _';
    if (password.length < 6) return 'Password: at least 6 characters';
    const { data, error } = await this.client.auth.signUp({ email: emailOf(name), password, options: { data: { username: name } } });
    if (error) return /registered|exists/i.test(error.message) ? 'That name is taken' : error.message;
    if (!data.session || !data.user) return 'Account created, but sign-in failed. Try logging in.';
    const { error: pe } = await this.client.from('profiles').insert({ id: data.user.id, username: name });
    if (pe) return /duplicate|unique/i.test(pe.message) ? 'That name is taken' : pe.message;
    await this.loggedIn(data.user.id);
    return null;
  }

  async signIn(name: string, password: string): Promise<string | null> {
    if (!this.client) return 'Online play is not set up';
    const { data, error } = await this.client.auth.signInWithPassword({ email: emailOf(name.trim()), password });
    if (error || !data.user) return 'Wrong name or password';
    await this.loggedIn(data.user.id);
    return null;
  }

  async signOut(): Promise<void> {
    if (!this.client) return;
    if (this.lobby) await this.client.removeChannel(this.lobby);
    this.lobby = null;
    await this.client.auth.signOut();
    this.user = null;
    this.friends = [];
    this.online.clear();
    this.onChange();
  }

  private async loggedIn(id: string): Promise<void> {
    const c = this.client!;
    const { data } = await c.from('profiles').select('username').eq('id', id).maybeSingle();
    let name = data?.username as string | undefined;
    if (!name) {
      // the profile row went missing (e.g. sign-up interrupted): recreate it from the account
      const { data: u } = await c.auth.getUser();
      name = (u.user?.user_metadata?.username as string | undefined) ?? `Player_${id.slice(0, 4)}`;
      await c.from('profiles').insert({ id, username: name });
    }
    this.user = { id, name };
    this.me.name = name;
    await this.refreshFriends();
    this.joinLobby();
    this.onChange();
  }

  /** Everyone online shares one presence channel; we only look at our friends in it. */
  private joinLobby(): void {
    const c = this.client!;
    const me = this.user!;
    this.lobby = c.channel('lobby', { config: { presence: { key: me.id }, broadcast: { self: false } } });
    this.lobby
      .on('presence', { event: 'sync' }, () => {
        const state = this.lobby!.presenceState<Presence>();
        this.online.clear();
        for (const [id, metas] of Object.entries(state)) if (metas[0]) this.online.set(id, metas[0]);
        this.applyOnline();
      })
      .on('broadcast', { event: 'invite' }, ({ payload }) => {
        const p = payload as { to: string; from: string; name: string; party: string };
        if (p.to === me.id && this.friends.some((f) => f.id === p.from && f.status === 'accepted')) this.onInvite({ id: p.from, name: p.name }, p.party);
      })
      .on('broadcast', { event: 'friends' }, ({ payload }) => {
        if ((payload as { to: string }).to === me.id) void this.refreshFriends().then(() => this.onChange());
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void this.lobby!.track(this.me);
      });
  }

  private applyOnline(): void {
    for (const f of this.friends) {
      const p = this.online.get(f.id);
      f.online = !!p;
      f.party = p?.party ?? null;
      f.inMatch = p?.inMatch ?? false;
    }
    this.onChange();
  }

  /** Tell friends which party you are in and whether you are mid-match. */
  setStatus(party: string | null, inMatch: boolean): void {
    if (this.me.party === party && this.me.inMatch === inMatch) return;
    this.me.party = party;
    this.me.inMatch = inMatch;
    if (this.lobby) void this.lobby.track(this.me);
  }

  async refreshFriends(): Promise<void> {
    const c = this.client;
    const me = this.user;
    if (!c || !me) return;
    const { data } = await c.from('friendships').select('requester, addressee, status');
    const rows = (data ?? []) as { requester: string; addressee: string; status: string }[];
    const ids = rows.map((r) => (r.requester === me.id ? r.addressee : r.requester));
    const names = new Map<string, string>();
    if (ids.length) {
      const { data: ps } = await c.from('profiles').select('id, username').in('id', ids);
      for (const p of (ps ?? []) as { id: string; username: string }[]) names.set(p.id, p.username);
    }
    this.friends = rows.map((r) => {
      const id = r.requester === me.id ? r.addressee : r.requester;
      const status: Friend['status'] = r.status === 'accepted' ? 'accepted' : r.requester === me.id ? 'outgoing' : 'incoming';
      return { id, name: names.get(id) ?? '?', status, online: false, party: null, inMatch: false };
    }).sort((a, b) => a.name.localeCompare(b.name));
    this.applyOnline();
  }

  async addFriend(name: string): Promise<string | null> {
    const c = this.client, me = this.user;
    if (!c || !me) return 'Log in first';
    name = name.trim();
    if (name.toLowerCase() === me.name.toLowerCase()) return "That's you!";
    if (!NAME_RE.test(name)) return 'No player with that name';
    const { data } = await c.from('profiles').select('id, username').ilike('username', name.replace(/[%_]/g, '\\$&')).maybeSingle();
    if (!data) return 'No player with that name';
    const other = data as { id: string; username: string };
    const known = this.friends.find((f) => f.id === other.id);
    if (known?.status === 'accepted') return `${other.username} is already your friend`;
    if (known?.status === 'incoming') return this.accept(other.id);
    if (known) return 'Request already sent';
    const { error } = await c.from('friendships').insert({ requester: me.id, addressee: other.id });
    if (error) return error.message;
    this.poke(other.id);
    await this.refreshFriends();
    return null;
  }

  async accept(id: string): Promise<string | null> {
    const c = this.client, me = this.user;
    if (!c || !me) return 'Log in first';
    const { error } = await c.from('friendships').update({ status: 'accepted' }).eq('requester', id).eq('addressee', me.id);
    if (error) return error.message;
    this.poke(id);
    await this.refreshFriends();
    return null;
  }

  /** Decline a request, take one back, or end a friendship. */
  async remove(id: string): Promise<void> {
    const c = this.client, me = this.user;
    if (!c || !me) return;
    await c.from('friendships').delete().or(`and(requester.eq.${me.id},addressee.eq.${id}),and(requester.eq.${id},addressee.eq.${me.id})`);
    this.poke(id);
    await this.refreshFriends();
  }

  /** The other player's list should reload. */
  private poke(id: string): void {
    void this.lobby?.send({ type: 'broadcast', event: 'friends', payload: { to: id } });
  }

  invite(friendId: string, partyHost: string): void {
    if (!this.user) return;
    void this.lobby?.send({ type: 'broadcast', event: 'invite', payload: { to: friendId, from: this.user.id, name: this.user.name, party: partyHost } });
  }

  /** The lobby channel of the party hosted by `hostId`. */
  room(hostId: string): Room {
    return new SupabaseRoom(this.client!, hostId, this.user!.id);
  }
}
