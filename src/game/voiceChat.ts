import type { VoiceSignalPayload } from '../../shared/types.ts';

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export class VoiceChatManager {
  private localStream: MediaStream | null = null;
  private localId = '';
  private peers = new Map<string, PeerEntry>();
  private sendSignal: (targetId: string, signal: VoiceSignalPayload) => void;
  private sendSpeakingStatus: (speaking: boolean) => void;

  constructor(
    sendSignal: (targetId: string, signal: VoiceSignalPayload) => void,
    sendSpeakingStatus: (speaking: boolean) => void
  ) {
    this.sendSignal = sendSignal;
    this.sendSpeakingStatus = sendSpeakingStatus;
  }

  public isActive(): boolean {
    return this.localStream !== null;
  }

  public async enable(localPlayerId: string, peerIds: string[]): Promise<{ ok: boolean; error?: string }> {
    this.localId = localPlayerId;
    if (this.localStream) {
      this.syncPeers(peerIds);
      this.sendSpeakingStatus(true);
      return { ok: true };
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      return {
        ok: false,
        error: 'Voice chat requires microphone & WebRTC support (HTTPS or localhost). Use Text Chat anytime!',
      };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.localStream = stream;
      this.sendSpeakingStatus(true);
      this.syncPeers(peerIds);
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Microphone access denied or unavailable — Text Chat is still active.',
      };
    }
  }

  public disable(): void {
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }
    this.sendSpeakingStatus(false);
    this.closeAllPeers();
  }

  public syncPeers(peerIds: string[]): void {
    const active = new Set(peerIds.filter((id) => id !== this.localId));
    for (const [id, entry] of this.peers.entries()) {
      if (!active.has(id)) {
        entry.pc.close();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
        this.peers.delete(id);
      }
    }

    if (!this.localStream || !this.localId) return;

    for (const peerId of active) {
      if (!this.peers.has(peerId) && this.localId < peerId) {
        this.initiateOffer(peerId).catch(() => {});
      }
    }
  }

  private getOrCreatePeer(peerId: string): PeerEntry {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.ontrack = (ev) => {
      const [stream] = ev.streams;
      if (stream) {
        audioEl.srcObject = stream;
        audioEl.play().catch(() => {});
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendSignal(peerId, {
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    const entry: PeerEntry = { pc, audioEl };
    this.peers.set(peerId, entry);
    return entry;
  }

  private async initiateOffer(peerId: string): Promise<void> {
    const { pc } = this.getOrCreatePeer(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    if (pc.localDescription) {
      this.sendSignal(peerId, {
        kind: 'offer',
        sdp: {
          type: pc.localDescription.type as 'offer',
          sdp: pc.localDescription.sdp,
        },
      });
    }
  }

  public async handleSignal(localPlayerId: string, fromId: string, signal: VoiceSignalPayload): Promise<void> {
    this.localId = localPlayerId;
    if (typeof RTCPeerConnection === 'undefined') return;

    const { pc } = this.getOrCreatePeer(fromId);
    try {
      if (signal.kind === 'offer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        if (this.localStream && pc.getSenders().length === 0) {
          for (const track of this.localStream.getTracks()) {
            pc.addTrack(track, this.localStream);
          }
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          this.sendSignal(fromId, {
            kind: 'answer',
            sdp: {
              type: pc.localDescription.type as 'answer',
              sdp: pc.localDescription.sdp,
            },
          });
        }
      } else if (signal.kind === 'answer' && signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      } else if (signal.kind === 'ice' && signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    } catch {
      // Ignore transient signaling race conditions
    }
  }

  private closeAllPeers(): void {
    for (const entry of this.peers.values()) {
      entry.pc.close();
      entry.audioEl.srcObject = null;
      entry.audioEl.remove();
    }
    this.peers.clear();
  }

  public destroy(): void {
    this.disable();
  }
}
