/**
 * A party: you and up to three friends in the lobby, then in a match together.
 * The host's phone runs the match (bots, hits, flags); friends get a direct link to the host.
 */
import type { Look } from '../game/looks';
import { PeerLink, Room } from './link';
import type { GameMsg, NetPort, RosterEntry } from './protocol';

export interface Member {
  id: string;
  name: string;
  look: Look;
  weapon: string;
  secondary?: string;
}

export interface PartySettings {
  mode: string;
  map: string;
  difficulty: string;
  /** Clash: players per team */
  size?: number;
}

export interface PartyState {
  host: string;
  members: Member[];
  settings: PartySettings;
  inMatch: boolean;
}

export interface StartInfo {
  settings: PartySettings;
  roster: RosterEntry[];
  seed: number;
}

export const MAX_PARTY = 4;
/** modes that work with friends so far */
export const PARTY_MODES = ['tdm', 'flag', 'zone', 'ladder', 'yard'];

type RoomMsg =
  | { k: 'hello'; m: Member }
  | { k: 'state'; s: PartyState }
  | { k: 'sig'; d: unknown }
  | { k: 'bye' };

type LinkMsg = { k: 'g'; m: GameMsg } | { k: 'start'; s: StartInfo } | { k: 'state'; s: PartyState };

export class Party {
  state: PartyState;
  private links = new Map<string, PeerLink>();
  private helloTimer = 0;
  private gone = false;
  /** lobby changed (members, settings, connection) */
  onChange: () => void = () => {};
  /** the host pressed Play: build the match */
  onStart: (s: StartInfo) => void = () => {};
  /** a match message arrived */
  onGame: (m: GameMsg, from: string) => void = () => {};
  /** host side: a friend dropped out (mid-match a bot takes over) */
  onPeerGone: (id: string) => void = () => {};
  /** friend side: the party is over (host left or never answered) */
  onClosed: (why: string) => void = () => {};

  private constructor(private room: Room, private me: Member, readonly hostId: string, settings: PartySettings) {
    this.state = { host: hostId, members: [me], settings, inMatch: false };
    room.onMessage = (from, data) => this.roomMsg(from, data as RoomMsg);
  }

  /** Open a party others can join. */
  static host(room: Room, me: Member, settings: PartySettings): Party {
    return new Party(room, me, room.me, settings);
  }

  /** Join a friend's party; keeps saying hello until the host answers. */
  static join(room: Room, me: Member, hostId: string): Party {
    const p = new Party(room, me, hostId, { mode: 'tdm', map: 'dune', difficulty: 'normal' });
    p.state.members = [];
    const hello = () => room.send(hostId, { k: 'hello', m: p.me } satisfies RoomMsg);
    hello();
    let tries = 0;
    p.helloTimer = window.setInterval(() => {
      if (p.links.get(hostId)?.open) return;
      if (++tries > 12) {
        p.close('Could not reach the party');
        return;
      }
      hello();
    }, 1500);
    return p;
  }

  get isHost(): boolean {
    return this.room.me === this.hostId;
  }

  get myId(): string {
    return this.room.me;
  }

  /** Is the direct link to this member up? (the host is always "connected" to itself) */
  connected(id: string): boolean {
    if (id === this.room.me) return true;
    // a friend only links to the host; if that link is up, the host vouches for the rest
    return !!this.links.get(this.isHost ? id : this.hostId)?.open;
  }

  /** Your name, look or weapons changed. */
  updateMe(m: Partial<Member>): void {
    Object.assign(this.me, m);
    if (this.isHost) {
      const i = this.state.members.findIndex((x) => x.id === this.me.id);
      if (i >= 0) this.state.members[i] = { ...this.me };
      this.broadcastState();
    } else this.room.send(this.hostId, { k: 'hello', m: this.me } satisfies RoomMsg);
  }

  setSettings(s: Partial<PartySettings>): void {
    if (!this.isHost) return;
    Object.assign(this.state.settings, s);
    this.broadcastState();
  }

  setInMatch(on: boolean): void {
    if (!this.isHost) return;
    this.state.inMatch = on;
    this.broadcastState();
  }

  /** Host: everyone connected plays; bots fill both teams up to `teamSize` (or more if the party is bigger). */
  start(botNames: string[], botWeapons: string[], teamSize = 3): StartInfo | null {
    if (!this.isHost) return null;
    const humans = this.state.members.filter((m) => this.connected(m.id));
    const size = Math.max(teamSize, humans.length);
    const roster: RosterEntry[] = humans.map((m) => ({
      name: m.name, team: 0, human: true, peer: m.id, look: m.look, weapon: m.weapon, secondary: m.secondary,
    }));
    const names = botNames.filter((n) => !humans.some((h) => h.name.toLowerCase() === n.toLowerCase()));
    let k = 0;
    for (let team = 0 as 0 | 1; team < 2; team++) {
      const have = roster.filter((r) => r.team === team).length;
      for (let i = have; i < size; i++) {
        roster.push({ name: names[k % names.length], team: team as 0 | 1, human: false, weapon: botWeapons[(i + team * 2) % botWeapons.length] });
        k++;
      }
    }
    const info: StartInfo = { settings: { ...this.state.settings }, roster, seed: (Math.random() * 2 ** 31) | 0 };
    this.state.inMatch = true;
    this.broadcastState();
    for (const l of this.links.values()) l.send({ k: 'start', s: info } satisfies LinkMsg);
    return info;
  }

  /** What a running match uses to talk to the others. */
  port(): NetPort {
    return {
      role: this.isHost ? 'host' : 'client',
      send: (m, o = {}) => {
        const msg: LinkMsg = { k: 'g', m };
        if (!this.isHost) {
          this.links.get(this.hostId)?.send(msg, o.fast);
          return;
        }
        if (o.to) {
          this.links.get(o.to)?.send(msg, o.fast);
          return;
        }
        for (const [id, l] of this.links) if (id !== o.except) l.send(msg, o.fast);
      },
    };
  }

  leave(): void {
    if (this.gone) return;
    this.room.send(this.isHost ? '*' : this.hostId, { k: 'bye' } satisfies RoomMsg);
    this.close('');
  }

  private close(why: string): void {
    if (this.gone) return;
    this.gone = true;
    window.clearInterval(this.helloTimer);
    for (const l of this.links.values()) {
      l.onClose = () => {};
      l.close();
    }
    this.links.clear();
    this.room.close();
    this.onClosed(why);
  }

  private broadcastState(): void {
    this.room.send('*', { k: 'state', s: this.state } satisfies RoomMsg);
    this.onChange();
  }

  private link(peer: string, initiator: boolean): PeerLink {
    let l = this.links.get(peer);
    if (l) return l;
    l = new PeerLink(peer, (d) => this.room.send(peer, { k: 'sig', d } satisfies RoomMsg), initiator);
    this.links.set(peer, l);
    l.onOpen = () => {
      if (this.isHost) this.broadcastState();
      else this.onChange();
    };
    l.onClose = () => {
      this.links.delete(peer);
      if (this.isHost) this.dropMember(peer);
      else if (peer === this.hostId) this.close('The host left the party');
    };
    l.onMessage = (data) => this.linkMsg(peer, data as LinkMsg);
    return l;
  }

  private dropMember(id: string): void {
    const before = this.state.members.length;
    this.state.members = this.state.members.filter((m) => m.id !== id);
    this.links.get(id)?.close();
    this.links.delete(id);
    if (this.state.members.length !== before) {
      this.onPeerGone(id);
      this.broadcastState();
    }
  }

  private roomMsg(from: string, m: RoomMsg): void {
    if (this.gone) return;
    if (this.isHost) {
      if (m.k === 'hello') {
        const i = this.state.members.findIndex((x) => x.id === from);
        if (i < 0 && this.state.members.length >= MAX_PARTY) return;
        const member = { ...m.m, id: from };
        if (i >= 0) this.state.members[i] = member;
        else this.state.members.push(member);
        this.link(from, true);
        this.broadcastState();
      } else if (m.k === 'sig') {
        void this.links.get(from)?.receive(m.d as never);
      } else if (m.k === 'bye') {
        this.dropMember(from);
      }
      return;
    }
    if (from !== this.hostId) return;
    if (m.k === 'state') {
      this.state = m.s;
      if (!m.s.members.some((x) => x.id === this.room.me)) {
        // the host's party is full, or we were dropped
        if (this.links.get(this.hostId)?.open) this.close('The party is full');
        return;
      }
      this.onChange();
    } else if (m.k === 'sig') {
      void this.link(from, false).receive(m.d as never);
    } else if (m.k === 'bye') {
      this.close('The host closed the party');
    }
  }

  private linkMsg(from: string, m: LinkMsg): void {
    if (m.k === 'g') this.onGame(m.m, from);
    else if (m.k === 'start' && !this.isHost) this.onStart(m.s);
    else if (m.k === 'state' && !this.isHost) {
      this.state = m.s;
      this.onChange();
    }
  }
}
