import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SwitchCamera,
  Video,
  VideoOff,
} from 'lucide-react';
import type { ChatPeer } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { useBackButton } from '../lib/useBackButton.ts';

export type CallMode = 'audio' | 'video';

export interface ActiveCallState {
  callId: string;
  peer: ChatPeer;
  mode: CallMode;
  direction: 'outgoing' | 'incoming';
}

export interface CallRealtimeEvent {
  nonce: number;
  type:
    | 'call:invite'
    | 'call:accept'
    | 'call:reject'
    | 'call:end'
    | 'call:unavailable'
    | 'call:offer'
    | 'call:answer'
    | 'call:ice';
  callId: string;
  fromUserId?: string;
  fromUser?: ChatPeer;
  mode?: CallMode;
  reason?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface DirectCallModalProps {
  call: ActiveCallState | null;
  latestEvent: CallRealtimeEvent | null;
  rtcConfig: RTCConfiguration;
  onSendSignal: (payload: Record<string, unknown>) => void;
  onClose: () => void;
}

function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function DirectCallModal({
  call,
  latestEvent,
  rtcConfig,
  onSendSignal,
  onClose,
}: DirectCallModalProps) {
  const [phase, setPhase] = useState<'ringing' | 'connecting' | 'connected' | 'ended'>('ringing');
  const [statusText, setStatusText] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const lastHandledNonceRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);

  const cleanupMedia = useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Ignore close errors
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    pendingIceRef.current = [];
  }, []);

  const scheduleClose = useCallback(
    (message: string, delayMs = 1500) => {
      cleanupMedia();
      setPhase('ended');
      setStatusText(message);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, delayMs);
    },
    [cleanupMedia, onClose]
  );

  // Initialize state when a new call starts
  useEffect(() => {
    if (!call) {
      cleanupMedia();
      return;
    }
    setPhase('ringing');
    setStatusText(
      call.direction === 'outgoing'
        ? call.mode === 'video'
          ? 'Memanggil video...'
          : 'Memanggil suara...'
        : call.mode === 'video'
          ? 'Video call masuk...'
          : 'Panggilan suara masuk...'
    );
    setElapsedSec(0);
    setMicMuted(false);
    setCamOff(false);
    setFacingMode('user');
    return () => {
      cleanupMedia();
    };
  }, [call?.callId, cleanupMedia]);

  // Call duration timer while connected
  useEffect(() => {
    if (!call || phase !== 'connected') return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [call, phase]);

  const attachLocalStream = useCallback((stream: MediaStream) => {
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }
  }, []);

  const createPeerConnection = useCallback(
    (activeCall: ActiveCallState) => {
      const pc = new RTCPeerConnection(rtcConfig);
      pcRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
            remoteStream.addTrack(track);
          }
        });
        if (!event.streams[0] && event.track) {
          remoteStream.addTrack(event.track);
        }
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStream;
          void remoteVideoRef.current.play().catch(() => {});
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
          void remoteAudioRef.current.play().catch(() => {});
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          onSendSignal({
            type: 'call:ice',
            callId: activeCall.callId,
            targetUserId: activeCall.peer.id,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setPhase('connected');
          setStatusText('Terhubung');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          scheduleClose('Panggilan berakhir');
        }
      };

      return pc;
    },
    [onSendSignal, rtcConfig, scheduleClose]
  );

  const acquireMedia = useCallback(
    async (mode: CallMode, facing: 'user' | 'environment' = 'user') => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser tidak mendukung akses mikrofon/kamera.');
      }
      return navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === 'video' ? { facingMode: facing } : false,
      });
    },
    []
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    while (pendingIceRef.current.length > 0) {
      const cand = pendingIceRef.current.shift();
      if (cand) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale candidates
        }
      }
    }
  }, []);

  const handleAcceptCall = useCallback(async () => {
    if (!call) return;
    setPhase('connecting');
    setStatusText('Menghubungkan...');
    try {
      const stream = await acquireMedia(call.mode, 'user');
      attachLocalStream(stream);
      const pc = createPeerConnection(call);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      onSendSignal({
        type: 'call:accept',
        callId: call.callId,
        targetUserId: call.peer.id,
      });
    } catch {
      onSendSignal({
        type: 'call:reject',
        callId: call.callId,
        targetUserId: call.peer.id,
        reason: 'Akses mikrofon/kamera ditolak.',
      });
      scheduleClose('Gagal mengakses mikrofon/kamera.', 1800);
    }
  }, [acquireMedia, attachLocalStream, call, createPeerConnection, onSendSignal, scheduleClose]);

  const handleRejectOrEnd = useCallback(() => {
    if (!call) {
      onClose();
      return;
    }
    if (phase === 'ringing' && call.direction === 'incoming') {
      onSendSignal({
        type: 'call:reject',
        callId: call.callId,
        targetUserId: call.peer.id,
        reason: 'Panggilan ditolak',
      });
    } else if (phase !== 'ended') {
      onSendSignal({
        type: 'call:end',
        callId: call.callId,
        targetUserId: call.peer.id,
      });
    }
    cleanupMedia();
    onClose();
  }, [call, cleanupMedia, onClose, onSendSignal, phase]);

  useBackButton(Boolean(call), handleRejectOrEnd, 'direct-call-modal');

  // Process incoming WebRTC signaling events for this call
  useEffect(() => {
    if (!call || !latestEvent) return;
    if (latestEvent.nonce === lastHandledNonceRef.current) return;
    if (latestEvent.callId !== call.callId) return;
    lastHandledNonceRef.current = latestEvent.nonce;

    const run = async () => {
      if (latestEvent.type === 'call:unavailable') {
        scheduleClose(latestEvent.reason || 'Pengguna sedang offline.', 1800);
        return;
      }
      if (latestEvent.type === 'call:reject') {
        scheduleClose(latestEvent.reason || 'Panggilan ditolak.', 1600);
        return;
      }
      if (latestEvent.type === 'call:end') {
        scheduleClose('Panggilan berakhir.', 1200);
        return;
      }
      if (latestEvent.type === 'call:accept' && call.direction === 'outgoing') {
        setPhase('connecting');
        setStatusText('Menghubungkan...');
        try {
          const stream = await acquireMedia(call.mode, 'user');
          attachLocalStream(stream);
          const pc = createPeerConnection(call);
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          onSendSignal({
            type: 'call:offer',
            callId: call.callId,
            targetUserId: call.peer.id,
            sdp: offer,
          });
        } catch {
          onSendSignal({
            type: 'call:end',
            callId: call.callId,
            targetUserId: call.peer.id,
          });
          scheduleClose('Gagal mengakses mikrofon/kamera.', 1800);
        }
        return;
      }
      if (latestEvent.type === 'call:offer' && latestEvent.sdp) {
        const pc = pcRef.current;
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(latestEvent.sdp));
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          onSendSignal({
            type: 'call:answer',
            callId: call.callId,
            targetUserId: call.peer.id,
            sdp: answer,
          });
          setPhase('connected');
          setStatusText('Terhubung');
        } catch {
          scheduleClose('Koneksi panggilan gagal.', 1600);
        }
        return;
      }
      if (latestEvent.type === 'call:answer' && latestEvent.sdp) {
        const pc = pcRef.current;
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(latestEvent.sdp));
          await flushPendingIce(pc);
          setPhase('connected');
          setStatusText('Terhubung');
        } catch {
          scheduleClose('Koneksi panggilan gagal.', 1600);
        }
        return;
      }
      if (latestEvent.type === 'call:ice' && latestEvent.candidate) {
        const pc = pcRef.current;
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(latestEvent.candidate));
          } catch {
            // Ignore transient ICE errors
          }
        } else {
          pendingIceRef.current.push(latestEvent.candidate);
        }
      }
    };

    void run();
  }, [
    acquireMedia,
    attachLocalStream,
    call,
    createPeerConnection,
    flushPendingIce,
    latestEvent,
    onSendSignal,
    scheduleClose,
  ]);

  function toggleMic() {
    const next = !micMuted;
    setMicMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  function toggleCamera() {
    const next = !camOff;
    setCamOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  async function handleSwitchCamera() {
    if (!call || call.mode !== 'video') return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      });
      const newTrack = nextStream.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTrack = localStreamRef.current?.getVideoTracks()[0];
      if (oldTrack && localStreamRef.current) {
        oldTrack.stop();
        localStreamRef.current.removeTrack(oldTrack);
        localStreamRef.current.addTrack(newTrack);
      }
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
      newTrack.enabled = !camOff;
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setFacingMode(nextFacing);
    } catch {
      // Ignore camera switch failure
    }
  }

  if (!call) return null;

  const isVideo = call.mode === 'video';
  const showIncomingControls = call.direction === 'incoming' && phase === 'ringing';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? 'Video call' : 'Panggilan suara'}
      className="fixed inset-0 z-[70] bg-slate-950 text-white flex flex-col justify-between overflow-hidden animate-fade-in"
    >
      {/* Hidden audio element for audio-only calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Remote video background when in video call */}
      {isVideo && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
            phase === 'connected' ? 'opacity-100' : 'opacity-25 blur-md'
          }`}
        />
      )}

      {/* Subtle gradient overlay */}
      <div
        className={`absolute inset-0 pointer-events-none ${
          isVideo && phase === 'connected'
            ? 'bg-gradient-to-b from-black/55 via-transparent to-black/75'
            : 'bg-gradient-to-b from-violet-950/90 via-slate-950/95 to-black'
        }`}
      />

      {/* Local PiP camera preview for video calls */}
      {isVideo && phase !== 'ended' && (
        <div className="absolute top-14 right-4 z-20 w-24 sm:w-28 aspect-[3/4] rounded-2xl overflow-hidden bg-slate-900 border border-white/25 shadow-2xl">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
              camOff ? 'opacity-0' : 'opacity-100'
            }`}
          />
          {camOff && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/95 text-slate-400">
              <VideoOff className="w-6 h-6" />
            </div>
          )}
        </div>
      )}

      {/* Top info bar */}
      <div className="relative z-10 pt-[max(1.25rem,env(safe-area-inset-top))] px-5 text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">
          {isVideo ? 'Video Call' : 'Panggilan Suara'}
        </p>
        {phase === 'connected' && (
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-emerald-300">
            {formatCallDuration(elapsedSec)}
          </p>
        )}
      </div>

      {/* Center peer identity (hidden during active video call so remote video is unobstructed) */}
      <div
        className={`relative z-10 flex flex-col items-center text-center px-6 transition-opacity ${
          isVideo && phase === 'connected' ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div
          className={`rounded-full p-1 ${
            phase === 'ringing' ? 'ring-4 ring-[#FF3358]/40 animate-pulse' : ''
          }`}
        >
          <Avatar
            name={call.peer.displayName}
            color={call.peer.avatarColor}
            src={call.peer.avatarUrl}
            size="2xl"
          />
        </div>
        <h2 className="mt-4 font-display text-2xl font-bold text-white">
          {call.peer.displayName}
        </h2>
        <p className="mt-1 text-sm text-white/70">@{call.peer.username}</p>
        <p className="mt-3 text-sm font-medium text-white/90">{statusText}</p>
      </div>

      {/* Bottom controls */}
      <div className="relative z-10 pb-[max(2rem,env(safe-area-inset-bottom))] px-6">
        {phase === 'ended' ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onClose}
              className="h-11 px-6 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-sm font-semibold text-white cursor-pointer"
            >
              Tutup
            </button>
          </div>
        ) : showIncomingControls ? (
          <div className="flex items-center justify-center gap-10">
            <button
              type="button"
              onClick={handleRejectOrEnd}
              aria-label="Tolak panggilan"
              className="flex flex-col items-center gap-2 cursor-pointer active:scale-95 transition-transform"
            >
              <span className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg shadow-rose-900/50">
                <PhoneOff className="w-7 h-7 text-white" />
              </span>
              <span className="text-xs font-semibold text-white/85">Tolak</span>
            </button>

            <button
              type="button"
              onClick={() => void handleAcceptCall()}
              aria-label="Terima panggilan"
              className="flex flex-col items-center gap-2 cursor-pointer active:scale-95 transition-transform"
            >
              <span className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-900/50">
                {isVideo ? (
                  <Video className="w-7 h-7 text-white" />
                ) : (
                  <Phone className="w-7 h-7 text-white" />
                )}
              </span>
              <span className="text-xs font-semibold text-white/85">Terima</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-4 sm:gap-5">
            <button
              type="button"
              onClick={toggleMic}
              aria-label={micMuted ? 'Nyalakan mikrofon' : 'Bisukan mikrofon'}
              className={`w-13 h-13 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                micMuted
                  ? 'bg-white text-slate-900 border-white'
                  : 'bg-white/15 hover:bg-white/25 text-white border-white/20 backdrop-blur-sm'
              }`}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {isVideo && (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label={camOff ? 'Nyalakan kamera' : 'Matikan kamera'}
                  className={`w-13 h-13 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                    camOff
                      ? 'bg-white text-slate-900 border-white'
                      : 'bg-white/15 hover:bg-white/25 text-white border-white/20 backdrop-blur-sm'
                  }`}
                >
                  {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchCamera()}
                  aria-label="Ganti kamera"
                  className="w-13 h-13 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 backdrop-blur-sm flex items-center justify-center transition-colors cursor-pointer"
                >
                  <SwitchCamera className="w-5 h-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleRejectOrEnd}
              aria-label="Akhiri panggilan"
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-900/50 cursor-pointer active:scale-95 transition-transform"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
