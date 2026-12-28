import { PipecatClient } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport } from "@pipecat-ai/small-webrtc-transport";
import type { BotState, InterviewPhase, RtcTicketResponse } from "../types";
import { apiUrl } from "./api";

export interface VoiceClientHandlers {
  onPhase: (phase: InterviewPhase) => void;
  onBotState: (state: BotState) => void;
  onCaption: (caption: { role: "interviewer" | "candidate"; text: string; final: boolean }) => void;
  onTimeRemaining: (seconds: number) => void;
  onNotice: (code: string, message: string) => void;
  onComplete: () => void;
  onError: (message: string, fatal: boolean) => void;
  onDisconnected: () => void;
}

export class VoiceSessionClient {
  private client: PipecatClient | null = null;
  private audioEl: HTMLAudioElement;
  private handlers: VoiceClientHandlers;

  constructor(audioEl: HTMLAudioElement, handlers: VoiceClientHandlers) {
    this.audioEl = audioEl;
    this.handlers = handlers;
  }

  private attachAudioTrack(track?: MediaStreamTrack): void {
    if (!track || track.kind !== "audio") return;
    const existing = this.audioEl.srcObject as MediaStream | null;
    if (existing && existing.getAudioTracks().some((t) => t.id === track.id)) return;
    this.audioEl.srcObject = new MediaStream([track]);
    this.audioEl.muted = false;
    this.audioEl.volume = 1.0;
    this.audioEl.play().catch(() => {
      this.handlers.onNotice(
        "autoplay",
        "Click anywhere on the page if you can't hear the interviewer audio."
      );
    });
  }

  async connect(ticket: RtcTicketResponse): Promise<void> {
    const transport = new SmallWebRTCTransport({
      iceServers: ticket.ice_servers?.length
        ? ticket.ice_servers
        : [{ urls: "stun:stun.l.google.com:19302" }],
    });

    this.client = new PipecatClient({
      transport,
      enableMic: false,
      enableCam: false,
      callbacks: {
        onConnected: () => {
          this.handlers.onBotState("connecting");
          this.attachAudioTrack(this.client?.tracks()?.bot?.audio);
        },
        onDisconnected: () => {
          this.handlers.onDisconnected();
        },
        onBotReady: () => {
          this.handlers.onBotState("connecting");
          this.attachAudioTrack(this.client?.tracks()?.bot?.audio);
        },
        onTrackStarted: (track, participant) => {
          if (track.kind === "audio" && (!participant || !participant.local)) {
            this.attachAudioTrack(track);
          }
        },
        onServerMessage: (raw) => {
          const msg = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
          const type = msg.type as string | undefined;
          if (type === "phase" && typeof msg.phase === "string") {
            this.handlers.onPhase(msg.phase as InterviewPhase);
          } else if (type === "bot_state" && typeof msg.state === "string") {
            this.handlers.onBotState(msg.state as BotState);
          } else if (type === "caption" && typeof msg.text === "string") {
            this.handlers.onCaption({
              role: msg.role === "candidate" ? "candidate" : "interviewer",
              text: msg.text,
              final: Boolean(msg.final),
            });
          } else if (type === "time_remaining" && typeof msg.seconds === "number") {
            this.handlers.onTimeRemaining(msg.seconds);
          } else if (type === "notice" && typeof msg.message === "string") {
            this.handlers.onNotice(String(msg.code || "notice"), msg.message);
          } else if (type === "interview_complete") {
            this.handlers.onComplete();
          }
        },
        onError: (err) => {
          const data =
            err && typeof err === "object" && "data" in err
              ? (err.data as Record<string, unknown> | undefined)
              : undefined;
          const fatal = Boolean(data?.fatal);
          const rawMsg =
            typeof data?.error === "string"
              ? data.error
              : err instanceof Error
                ? err.message
                : typeof err === "string"
                  ? err
                  : "Temporary voice service interruption.";
          this.handlers.onError(rawMsg, fatal);
        },
      },
    });

    await this.client.connect({
      webrtcRequestParams: {
        endpoint: apiUrl(ticket.offer_url),
      },
    });
  }

  setMicEnabled(enabled: boolean): void {
    this.client?.enableMic(enabled);
  }

  startAnswer(): void {
    this.setMicEnabled(true);
    this.sendMessage({ type: "answer_start" });
  }

  submitAnswer(): void {
    this.setMicEnabled(false);
    this.sendMessage({ type: "answer_submit" });
  }

  cancelAnswer(): void {
    this.setMicEnabled(false);
    this.sendMessage({ type: "answer_cancel" });
  }

  sendMessage(payload: Record<string, unknown>): void {
    try {
      this.client?.sendClientMessage("interview_action", payload);
    } catch {
      // Fallback handled by caller via REST
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.disconnect();
      } catch {
        // Ignore teardown errors
      }
      this.client = null;
    }
    this.audioEl.srcObject = null;
  }
}
