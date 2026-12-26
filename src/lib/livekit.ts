import { Room, Track, type LocalTrackPublication } from 'livekit-client';

export interface LiveKitTokenResponse {
  enabled: boolean;
  locked?: boolean;
  url?: string;
  token?: string;
  role?: 'host' | 'viewer';
}

export async function requestLiveKitToken(
  roomId: string,
  authToken?: string | null,
  signal?: AbortSignal
): Promise<LiveKitTokenResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch('/api/livekit/token', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ roomId }),
    signal,
  });
  if (res.status === 403) {
    return { enabled: false, locked: true };
  }
  if (!res.ok) {
    return { enabled: false };
  }
  const data = (await res.json()) as LiveKitTokenResponse;
  if (!data.enabled || !data.url || !data.token) {
    return { enabled: false };
  }
  return data;
}

export function createLiveKitRoom(): Room {
  return new Room({
    adaptiveStream: true,
    dynacast: true,
    stopLocalTrackOnUnpublish: false,
  });
}

export async function syncHostTracksToLiveKit(
  room: Room,
  stream: MediaStream,
  micMuted: boolean
): Promise<{
  videoPub: LocalTrackPublication | null;
  audioPub: LocalTrackPublication | null;
}> {
  const videoTrack = stream.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
  const audioTrack = stream.getAudioTracks().find((t) => t.readyState === 'live') ?? null;

  let videoPub: LocalTrackPublication | null = null;
  let audioPub: LocalTrackPublication | null = null;

  const existingVideoPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
  if (videoTrack) {
    if (existingVideoPub?.track?.mediaStreamTrack?.id === videoTrack.id) {
      videoPub = existingVideoPub;
    } else {
      if (existingVideoPub?.track) {
        await room.localParticipant.unpublishTrack(existingVideoPub.track, false).catch(() => {});
      }
      videoPub = await room.localParticipant.publishTrack(videoTrack, {
        source: Track.Source.Camera,
        simulcast: true,
        name: 'camera',
      });
    }
  }

  const existingAudioPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
  if (audioTrack) {
    if (existingAudioPub?.track?.mediaStreamTrack?.id === audioTrack.id) {
      audioPub = existingAudioPub;
    } else {
      if (existingAudioPub?.track) {
        await room.localParticipant.unpublishTrack(existingAudioPub.track, false).catch(() => {});
      }
      audioPub = await room.localParticipant.publishTrack(audioTrack, {
        source: Track.Source.Microphone,
        name: 'microphone',
      });
    }
    if (audioPub) {
      if (micMuted) {
        await audioPub.mute().catch(() => {});
      } else {
        await audioPub.unmute().catch(() => {});
      }
    }
  }

  return { videoPub, audioPub };
}
