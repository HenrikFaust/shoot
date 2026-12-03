/**
 * Talking to friends.
 *
 * A Room is a small shared channel everyone in a party listens to (Supabase Realtime online,
 * a BroadcastChannel between two tabs for testing). It carries the lobby and the WebRTC
 * handshake. The match itself then runs over direct WebRTC data channels between the phones:
 * in the same WLAN the data never leaves the house.
 */

export interface Room {
  /** my id in this room */
  readonly me: string;
  /** to one member, or '*' for everyone else */
  send(to: string, data: unknown): void;
  onMessage: (from: string, data: unknown) => void;
  close(): void;
}

/** Two tabs of the same browser (dev testing): `?party=CODE&as=NAME`. */
export class BroadcastRoom implements Room {
  private ch: BroadcastChannel;
  onMessage: (from: string, data: unknown) => void = () => {};

  constructor(code: string, readonly me: string) {
    this.ch = new BroadcastChannel(`shoot-party-${code}`);
    this.ch.onmessage = (e) => {
      const { from, to, data } = e.data as { from: string; to: string; data: unknown };
      if (from !== this.me && (to === '*' || to === this.me)) this.onMessage(from, data);
    };
  }

  send(to: string, data: unknown): void {
    this.ch.postMessage({ from: this.me, to, data });
  }

  close(): void {
    this.ch.close();
  }
}

const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

type Sig = { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };

/**
 * One direct connection to one other member: a reliable channel for events and an
 * unreliable one for the 20-30 Hz state updates (a lost update is replaced by the next).
 */
export class PeerLink {
  private pc: RTCPeerConnection;
  private rel: RTCDataChannel | null = null;
  private fast: RTCDataChannel | null = null;
  private pending: RTCIceCandidateInit[] = [];
  private closed = false;
  open = false;
  onOpen: () => void = () => {};
  onClose: () => void = () => {};
  onMessage: (data: unknown) => void = () => {};

  constructor(readonly peer: string, private signal: (data: Sig) => void, initiator: boolean) {
    this.pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc.onicecandidate = (e) => {
      if (e.candidate) this.signal({ ice: e.candidate.toJSON() });
    };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      if (s === 'failed' || s === 'closed') this.close();
    };
    if (initiator) {
      this.bind(this.pc.createDataChannel('rel', { ordered: true }));
      this.bind(this.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      this.pc.onnegotiationneeded = async () => {
        try {
          await this.pc.setLocalDescription(await this.pc.createOffer());
          this.signal({ sdp: this.pc.localDescription!.toJSON() });
        } catch {
          this.close();
        }
      };
    } else {
      this.pc.ondatachannel = (e) => this.bind(e.channel);
    }
  }

  private bind(ch: RTCDataChannel): void {
    if (ch.label === 'fast') this.fast = ch;
    else this.rel = ch;
    ch.onopen = () => {
      if (this.rel?.readyState === 'open' && this.fast?.readyState === 'open' && !this.open) {
        this.open = true;
        this.onOpen();
      }
    };
    ch.onclose = () => this.close();
    ch.onmessage = (e) => {
      try {
        this.onMessage(JSON.parse(e.data as string));
      } catch {
        /* ignore garbage */
      }
    };
  }

  /** Handshake data from the other side (via the room). */
  async receive(d: Sig): Promise<void> {
    try {
      if (d.sdp) {
        await this.pc.setRemoteDescription(d.sdp);
        for (const c of this.pending.splice(0)) await this.pc.addIceCandidate(c);
        if (d.sdp.type === 'offer') {
          await this.pc.setLocalDescription(await this.pc.createAnswer());
          this.signal({ sdp: this.pc.localDescription!.toJSON() });
        }
      } else if (d.ice) {
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(d.ice);
        else this.pending.push(d.ice);
      }
    } catch {
      /* a late candidate after close etc. */
    }
  }

  send(data: unknown, fast = false): void {
    const ch = fast && this.fast?.readyState === 'open' ? this.fast : this.rel;
    if (ch?.readyState !== 'open') return;
    // don't let a slow phone pile up old position updates
    if (fast && ch.bufferedAmount > 64_000) return;
    ch.send(JSON.stringify(data));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    try {
      this.pc.close();
    } catch {
      /* already gone */
    }
    this.onClose();
  }
}
