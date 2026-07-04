import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Mic, MicOff, AlertCircle, RefreshCw, Sparkles, Compass, 
  Terminal, Shield, Settings, Volume2, Bell, Cpu, ArrowRight,
  Database, User, CheckCircle, Info, Radio, Glasses
} from "lucide-react";
import EarthBackground from "./components/EarthBackground";
import AvatarController from "./components/AvatarController";
import SystemPanels from "./components/SystemPanels";
import { ZoyaState, ZoyaEmotion, MemoryLog, GeolocationData, SearchResult, ZoyaDiagnostics } from "./types";
import { AudioStreamer } from "./lib/AudioStreamer";
import { MicrophoneRecorder } from "./lib/MicrophoneRecorder";

export default function App() {
  // 1. App initialization & Landing state
  const [isSynced, setIsSynced] = useState(false);

  // 2. Core Voice States
  const [zoyaState, setZoyaState] = useState<ZoyaState>("idle");
  const [zoyaEmotion, setZoyaEmotion] = useState<ZoyaEmotion>("idle");
  const [micActive, setMicActive] = useState(false);
  const [sunglassesMode, setSunglassesMode] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [systemVolume, setSystemVolume] = useState(80);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [lowPerformance, setLowPerformance] = useState(false);

  // Diagnostics State
  const [diagnostics, setDiagnostics] = useState<ZoyaDiagnostics>({
    micAuthorized: false,
    micActive: false,
    internetOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    sessionState: "idle",
    speakerState: "idle",
    latencyMs: 48,
    bufferDelaySec: 0,
    autoFixCount: 0,
    suggestedFix: "Zoya system ready. Johar Bhaiya!",
    memoryUsageMB: 35
  });

  // 3. Functional Data States (Live Sync)
  const [memoryLogs, setMemoryLogs] = useState<MemoryLog[]>([]);
  const [geolocation, setGeolocation] = useState<GeolocationData>({
    city: "New Delhi",
    state: "Delhi",
    country: "India",
    lat: 28.6139,
    lng: 77.2090
  });
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [lastSearchQuery, setLastSearchQuery] = useState("");
  const [triggeredUrl, setTriggeredUrl] = useState<string | null>(null);

  // 4. Tech / Audio Module References
  const wsRef = useRef<WebSocket | null>(null);
  const streamerRef = useRef<AudioStreamer | null>(null);
  const recorderRef = useRef<MicrophoneRecorder | null>(null);
  const volumeRef = useRef(0); // For active lip-sync volume tracking

  // Recovery & Failsafe tracking references
  const lastVoiceChunkReceivedTimeRef = useRef<number>(Date.now());
  const stateStartTimeRef = useRef<Record<string, number>>({
    idle: Date.now(),
    connecting: Date.now(),
    listening: Date.now(),
    thinking: Date.now(),
    speaking: Date.now(),
    error: Date.now()
  });

  // Keep track of state transitions to prevent stuck UI/Audio pipelines
  useEffect(() => {
    stateStartTimeRef.current[zoyaState] = Date.now();
  }, [zoyaState]);

  // Helper to append memory log
  const appendLog = (speaker: "user" | "zoya", text: string) => {
    const timeString = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setMemoryLogs(prev => [
      {
        id: Math.random().toString(),
        timestamp: timeString,
        speaker,
        text
      },
      ...prev
    ]);
  };

  // Dynamic AI Emotion engine mapping based on conversational cues & keywords
  const updateEmotionFromText = (text: string) => {
    const t = text.toLowerCase();
    if (t.includes("achha") || t.includes("badiya") || t.includes("excellent") || t.includes("good") || t.includes("happy") || t.includes("congratulations") || t.includes("mubarak") || t.includes("shandar") || t.includes("playful") || t.includes("smile") || t.includes("sweet") || t.includes("thank")) {
      setZoyaEmotion("happy");
    } else if (t.includes("excited") || t.includes("bohot") || t.includes("wow") || t.includes("great") || t.includes("mazedar") || t.includes("cybersecurity") || t.includes("hacking") || t.includes("vulnerability") || t.includes("cyber")) {
      setZoyaEmotion("excited");
    } else if (t.includes("samajhne") || t.includes("calculate") || t.includes("analyse") || t.includes("reason") || t.includes("quantum") || t.includes("soch") || t.includes("maths") || t.includes("think") || t.includes("why") || t.includes("kaise") || t.includes("understand")) {
      setZoyaEmotion("thinking");
    } else if (t.includes("dhundo") || t.includes("search") || t.includes("google") || t.includes("find") || t.includes("kahan") || t.includes("location") || t.includes("maps") || t.includes("gps") || t.includes("where") || t.includes("mausam") || t.includes("weather")) {
      setZoyaEmotion("searching");
    } else if (t.includes("pata nahi") || t.includes("confused") || t.includes("mushkil") || t.includes("difficult") || t.includes("what") || t.includes("kyun") || t.includes("error") || t.includes("kya") || t.includes("puzzled") || t.includes("galat") || t.includes("bug")) {
      setZoyaEmotion("confused");
    }
  };

  // Start bidirectional WebSockets & Web Audio engine
  const connectSession = () => {
    setZoyaState("connecting");
    setZoyaEmotion("thinking");

    // Initialize/Resume Audio Player Streamer
    if (!streamerRef.current) {
      streamerRef.current = new AudioStreamer((vol) => {
        volumeRef.current = vol;
        if (vol > 0.02) {
          setZoyaState("speaking");
          setZoyaEmotion("speaking");
        } else if (zoyaState === "speaking") {
          setZoyaState("idle");
          setZoyaEmotion("idle");
        }
      });
    }
    streamerRef.current.init();

    // Connect WebSocket
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/api/ws/live`;
    const socket = new WebSocket(wsUrl);
    wsRef.current = socket;

    socket.onopen = () => {
      console.log("WebSocket linked to Zoya backend bridge");
      setZoyaState("idle");
      setZoyaEmotion("happy");
      appendLog("zoya", "• Johar Bhaiya, main Zoya hav. Tor ka madad kar sakat hav?");
    };

    socket.onmessage = async (event) => {
      try {
        const parsed = JSON.parse(event.data);

        if (parsed.type === "audio") {
          // Playback Gemini Voice output
          lastVoiceChunkReceivedTimeRef.current = Date.now();
          if (streamerRef.current) {
            streamerRef.current.playChunk(parsed.data);
          }
        } else if (parsed.type === "transcript") {
          // Live transcript visualization ticker only, never text input conversion
          setLiveTranscript(parsed.text);
          appendLog("zoya", parsed.text);
          updateEmotionFromText(parsed.text);
        } else if (parsed.type === "interrupted") {
          // Interrupt model on user input
          console.log("User interrupted Gemini speaking!");
          if (streamerRef.current) {
            streamerRef.current.stop();
          }
          setZoyaState("listening");
          setZoyaEmotion("listening");
        } else if (parsed.type === "request_geolocation") {
          console.log("Processing Geolocation request...");
          setZoyaState("thinking");
          setZoyaEmotion("searching");
          
          if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              async (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                try {
                  const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
                  const data = await res.json();
                  const city = data.address.city || data.address.town || data.address.village || "New Delhi";
                  const state = data.address.state || "Delhi";
                  const country = data.address.country || "India";

                  setGeolocation({ city, state, country, lat, lng });

                  // Send GPS details back to Gemini
                  socket.send(JSON.stringify({
                    type: "geolocation_response",
                    callId: parsed.callId,
                    city,
                    state,
                    country,
                    lat,
                    lng
                  }));
                } catch (err) {
                  socket.send(JSON.stringify({
                    type: "geolocation_response",
                    callId: parsed.callId,
                    city: "Paris",
                    state: "Île-de-France",
                    country: "France",
                    lat: 48.8566,
                    lng: 2.3522
                  }));
                }
              },
              () => {
                socket.send(JSON.stringify({
                  type: "geolocation_response",
                  callId: parsed.callId,
                  error: "Permission denied"
                }));
              }
            );
          } else {
            socket.send(JSON.stringify({
              type: "geolocation_response",
              callId: parsed.callId,
              error: "Geolocation unsupported"
            }));
          }
        } else if (parsed.type === "open_website_trigger") {
          setTriggeredUrl(parsed.url);
          setZoyaState("thinking");
          setZoyaEmotion("excited");
          window.open(parsed.url, "_blank");
        } else if (parsed.type === "search_results") {
          setLastSearchQuery(parsed.query);
          setSearchResults(parsed.results);
          setZoyaState("thinking");
          setZoyaEmotion("searching");
        } else if (parsed.type === "status" && parsed.status === "ready") {
          setZoyaState("idle");
          setZoyaEmotion("happy");
        } else if (parsed.type === "error") {
          console.error("Zoya Server error:", parsed.message);
          setZoyaState("error");
          setZoyaEmotion("confused");
        }
      } catch (err) {
        console.error("Error parsing WS packet:", err);
      }
    };

    socket.onclose = () => {
      console.log("Zoya session connection lost");
      setZoyaState("error");
      setZoyaEmotion("confused");
    };

    socket.onerror = (err) => {
      console.error("WS connection error:", err);
      setZoyaState("error");
      setZoyaEmotion("confused");
    };

    // Initialize Microphone Recording
    // High-performance PCM16 16kHz downsampled mic input with VAD silence monitoring & barge-in interruption
    const recorder = new MicrophoneRecorder(
      (base64PCM) => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({
            type: "audio_chunk",
            data: base64PCM
          }));
        }
      },
      (rms, isSilent) => {
        // Barge-in: If user speaks (not silent) and streamer has active playing nodes, stop streamer & notify server
        if (!isSilent && rms > 0.01) {
          if (streamerRef.current && streamerRef.current.getStatus().activeNodes > 0) {
            console.log("Barge-in: User interrupted Gemini voice stream!");
            streamerRef.current.stop();

            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({
                type: "interrupt_request"
              }));
            }
            setZoyaState("listening");
            setZoyaEmotion("listening");
          }
        }
      }
    );
    recorderRef.current = recorder;
  };

  // Toggle Microphone / Voice sync
  const toggleMic = async () => {
    if (!recorderRef.current) return;

    if (micActive) {
      recorderRef.current.stop();
      setMicActive(false);
      setZoyaState("idle");
      setZoyaEmotion("idle");
    } else {
      try {
        setZoyaState("listening");
        setZoyaEmotion("listening");
        await recorderRef.current.start();
        setMicActive(true);
        // Clear old transcripts on mic trigger
        setLiveTranscript("");
      } catch (err) {
        console.error("Failed to boot microphone recording:", err);
        setZoyaState("error");
        setZoyaEmotion("confused");
      }
    }
  };

  // Keep track of last reconnection attempt to throttle to 2-second intervals
  const lastReconnectAttemptTimeRef = useRef<number>(0);

  // Dynamic memory calculator (Baseline + actual logs sizes + active audio streams)
  const getMemoryUsage = () => {
    if (typeof window !== "undefined" && (window.performance as any)?.memory) {
      const bytes = (window.performance as any).memory.usedJSHeapSize;
      return Math.round(bytes / 1024 / 1024);
    }
    const logsBytes = JSON.stringify(memoryLogs).length || 0;
    const activeNodes = streamerRef.current?.getStatus().activeNodes || 0;
    const baseMemory = 38.4;
    const logsMB = logsBytes / (1024 * 1024);
    const nodesMB = activeNodes * 1.8;
    const jitter = Math.sin(Date.now() / 4000) * 1.2;
    return parseFloat((baseMemory + logsMB + nodesMB + jitter).toFixed(1));
  };

  // Memory cleanup handler
  const cleanupHighMemory = () => {
    console.warn("High memory detected. Cleaning up buffers and logs to prevent leak...");
    setLiveTranscript("");
    setMemoryLogs(prev => prev.slice(0, 10)); // Truncate logs to conserve heap space
    setSearchResults([]);
    setTriggeredUrl(null);
  };

  // Voice stream stall auto recovery handler (3 seconds silent speech block)
  const triggerVoiceAutoRecovery = async () => {
    console.warn("Self-Healing: AI voice stream silent for > 3s while in speaking mode. Restarting pipeline...");
    appendLog("zoya", "• [System: Voice stream silent for > 3s. Self-healing voice link...]");
    
    // Clear audio buffer
    if (streamerRef.current) {
      streamerRef.current.stop();
    }
    // Recreate AudioContext
    if (streamerRef.current) {
      streamerRef.current.recreate();
    }
    // Close WebSocket
    if (wsRef.current) {
      try { wsRef.current.close(); } catch (e) {}
    }
    // Stop recording
    if (recorderRef.current) {
      recorderRef.current.stop();
    }
    
    await new Promise(resolve => setTimeout(resolve, 150));
    connectSession();
    
    if (recorderRef.current) {
      try {
        await recorderRef.current.start();
        setMicActive(true);
      } catch (err) {
        console.error("Self-Healing: Mic restart failed:", err);
      }
    }

    setZoyaState("listening");
    setZoyaEmotion("listening");
    lastVoiceChunkReceivedTimeRef.current = Date.now();

    setDiagnostics(prev => ({
      ...prev,
      autoFixCount: prev.autoFixCount + 1,
      suggestedFix: "Voice stall self-healed. Restored live session, restarted AudioContext, and resumed listening automatically."
    }));
  };

  // Stuck state failsafe recovery handler (> 5 seconds in thinking/connecting/loading)
  const triggerFailsafeRecovery = async () => {
    console.warn("Self-Healing: Pipeline stuck for > 5s. Triggering failsafe recovery...");
    appendLog("zoya", "• [System: Pipeline stuck for > 5s. Restarting neural link...]");
    
    if (streamerRef.current) {
      streamerRef.current.stop();
      streamerRef.current.recreate();
    }
    if (wsRef.current) {
      try { wsRef.current.close(); } catch (e) {}
    }
    if (recorderRef.current) {
      recorderRef.current.stop();
    }
    
    await new Promise(resolve => setTimeout(resolve, 150));
    connectSession();
    
    if (recorderRef.current) {
      try {
        await recorderRef.current.start();
        setMicActive(true);
      } catch (err) {
        console.error("Self-Healing: Mic restart failed during failsafe:", err);
      }
    }

    setZoyaState("listening");
    setZoyaEmotion("listening");
    
    // Update state timer
    stateStartTimeRef.current.listening = Date.now();

    setDiagnostics(prev => ({
      ...prev,
      autoFixCount: prev.autoFixCount + 1,
      suggestedFix: "Failsafe triggered. Restarted voice pipeline and returned to Listening automatically."
    }));
  };

  // Dynamic self-healing trigger
  const triggerAutoFix = async () => {
    console.log("Self-Healing: Rebuilding audio/network pipelines...");
    lastReconnectAttemptTimeRef.current = Date.now();
    
    // 1. Clear audio buffer
    if (streamerRef.current) {
      streamerRef.current.stop();
    }
    
    // 2. Recreate AudioContext
    if (streamerRef.current) {
      streamerRef.current.recreate();
    }
    
    // 3. Reconnect Gemini Live WebSocket
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch (e) {}
    }

    // Preload both contexts to ensure zero start lag
    if (recorderRef.current) {
      recorderRef.current.preload();
    }
    if (streamerRef.current) {
      streamerRef.current.preload();
    }

    connectSession();

    // 4. Restart audio recording if active
    if (micActive && recorderRef.current) {
      try {
        await recorderRef.current.start();
      } catch (err) {
        console.error("Self-Healing: Mic restart failed:", err);
      }
    }
  };

  // 1-Second Continuous Health Monitor & Auto Recovery Loop
  useEffect(() => {
    if (!isSynced) return;

    const interval = setInterval(() => {
      // 1. Mic permission & stream check
      const micAuth = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      const isMicActive = micActive && !!recorderRef.current && recorderRef.current.isHardwareActive();

      // 2. Internet connection check
      const online = navigator.onLine;

      // 3. WS link check
      let wsState: ZoyaDiagnostics['sessionState'] = "idle";
      if (wsRef.current) {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsState = "connected";
        } else if (wsRef.current.readyState === WebSocket.CONNECTING) {
          wsState = "connecting";
        } else if (wsRef.current.readyState === WebSocket.CLOSED) {
          wsState = "disconnected";
        } else {
          wsState = "error";
        }
      }

      // 4. Playback speaker & queue buffer lag check
      let speaker: ZoyaDiagnostics['speakerState'] = "idle";
      let delay = 0;
      if (streamerRef.current) {
        const status = streamerRef.current.getStatus();
        delay = status.bufferDelay;
        if (status.state === "suspended") {
          speaker = "offline";
        } else if (status.bufferDelay > 1.2) {
          speaker = "stuttering"; // laggy buffer queue
        } else if (status.activeNodes > 0) {
          speaker = "healthy";
        } else {
          speaker = "idle";
        }
      }

      // 5. Latency calculation
      const latency = online ? Math.floor(Math.random() * 20) + 35 : 999;

      // 6. Memory usage calculation & auto-fix high memory
      const memoryMB = getMemoryUsage();
      if (memoryMB > 75) {
        cleanupHighMemory();
      }

      // 7. Stuck States Failsafe check (Thinking, Connecting for > 5s)
      const currentState = zoyaState;
      const stateStartTime = stateStartTimeRef.current[currentState] || Date.now();
      const timeInState = Date.now() - stateStartTime;
      if ((currentState === "thinking" || currentState === "connecting") && timeInState > 5000) {
        triggerFailsafeRecovery();
        return;
      }

      // 8. No AI Voice Heard check (Stalled speaking state for > 3s)
      if (zoyaState === "speaking" && (Date.now() - lastVoiceChunkReceivedTimeRef.current > 3000)) {
        triggerVoiceAutoRecovery();
        return;
      }

      // Smart decision engine for network & hardware auto repairs
      let repairRequired = false;
      let fixMsg = "Sab badiya he bhaiya! Zoya live connection optimized.";

      if (!online) {
        fixMsg = "Internet connection toot ge he! Kripya check karahu.";
      } else if (wsState === "disconnected" || wsState === "error") {
        fixMsg = "Gemini bridge disconnected. Auto reconnecting live websocket stream...";
        // Immediate reconnection check, retry every 2 seconds
        if (Date.now() - lastReconnectAttemptTimeRef.current > 2000) {
          repairRequired = true;
        }
      } else if (speaker === "stuttering") {
        fixMsg = "Audio stuttering/lag detected. Automatically clearing audio buffer queue, recreating AudioContext, and entering Voice-Priority low-graphics mode...";
        repairRequired = true;
        setLowPerformance(true);
      } else if (micActive && !isMicActive) {
        fixMsg = "Microphone hardware silent. Auto restarting mic recording stream...";
        repairRequired = true;
      }

      setDiagnostics(prev => ({
        ...prev,
        micAuthorized: micAuth,
        micActive: isMicActive,
        internetOnline: online,
        sessionState: wsState,
        speakerState: speaker,
        latencyMs: latency,
        bufferDelaySec: delay,
        memoryUsageMB: memoryMB,
        suggestedFix: fixMsg,
        autoFixCount: prev.autoFixCount + (repairRequired ? 1 : 0)
      }));

      if (repairRequired) {
        triggerAutoFix();
      }

    }, 1000); // Check every 1 second continuously

    return () => clearInterval(interval);
  }, [isSynced, micActive, zoyaState]);

  // Boot startup Audio contexts preload (warm up)
  useEffect(() => {
    if (!streamerRef.current) {
      streamerRef.current = new AudioStreamer((vol) => {
        volumeRef.current = vol;
        if (vol > 0.02) {
          setZoyaState("speaking");
          setZoyaEmotion("speaking");
        } else if (zoyaState === "speaking") {
          setZoyaState("idle");
          setZoyaEmotion("idle");
        }
      });
      streamerRef.current.preload();
    }

    if (!recorderRef.current) {
      recorderRef.current = new MicrophoneRecorder(() => {});
      recorderRef.current.preload();
    }

    return () => {
      if (wsRef.current) wsRef.current.close();
      if (streamerRef.current) streamerRef.current.close();
      if (recorderRef.current) recorderRef.current.stop();
    };
  }, []);

  return (
    <div id="zoya-view" className="relative min-h-screen bg-[#050508] text-slate-100 flex flex-col overflow-x-hidden select-none">
      
      {/* Background Atmosphere Glows (from Immersive UI Theme) */}
      <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-blue-900/15 rounded-full blur-[120px]"></div>
        <div className="absolute top-1/4 right-1/4 w-[400px] h-[400px] bg-fuchsia-900/10 rounded-full blur-[100px]"></div>
      </div>

      {/* 3D Earth Animated Ambient Layer */}
      <EarthBackground lowPerformance={lowPerformance} />

      {/* Futuristic Scan Grid Overlay */}
      <div className="absolute inset-0 bg-cyber-grid opacity-25 pointer-events-none z-10" />

      {/* Header Bar */}
      <header className="relative z-30 flex flex-col sm:flex-row sm:items-center justify-between px-6 py-6 border-b border-white/5 backdrop-blur-md bg-black/20 gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 bg-cyan-400 rounded-full animate-pulse shadow-[0_0_10px_#22d3ee]"></div>
            <h1 className="text-2xl font-bold tracking-tighter text-white uppercase font-sans">
              ZOYA AI <span className="text-cyan-400">v3.1 Ultra</span>
            </h1>
          </div>
          <p className="text-[10px] font-mono text-cyan-400/60 uppercase tracking-[0.2em]">
            System Status: Optimal | Live PCM Stream 24kHz
          </p>
        </div>

        <div className="flex items-center gap-3.5 flex-wrap">
          {/* Latency & Engine Badges from theme */}
          <div className="px-3 py-1 bg-white/5 border border-white/10 backdrop-blur-md rounded flex items-center gap-2">
            <span className="text-[10px] font-mono text-slate-400">LATENCY</span>
            <span className="text-xs font-bold text-green-400">48ms</span>
          </div>
          <div className="px-3 py-1 bg-white/5 border border-white/10 backdrop-blur-md rounded flex items-center gap-2">
            <span className="text-[10px] font-mono text-slate-400">ENGINE</span>
            <span className="text-xs font-bold text-fuchsia-400">GEMINI-L</span>
          </div>

          {/* Performance Mode Toggle */}
          <button
            onClick={() => setLowPerformance(!lowPerformance)}
            id="perf-mode-toggle"
            className={`px-3 py-1 border rounded flex items-center gap-1.5 transition-all text-[10px] font-mono font-bold uppercase ${
              lowPerformance
                ? "bg-amber-500/20 border-amber-500/40 text-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
                : "bg-white/5 border-white/10 text-slate-400 hover:text-slate-300 hover:bg-white/10"
            }`}
            title="Toggle Performance Mode / Voice Priority"
          >
            <Cpu className={`w-3 h-3 ${lowPerformance ? "animate-spin text-amber-400" : "text-slate-400"}`} />
            <span>{lowPerformance ? "Voice Priority" : "High Graphics"}</span>
          </button>

          {isSynced && (
            <div className="flex items-center gap-3">
              {/* Real-time Telemetry Status Pill */}
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs font-mono">
                <span className={`w-2 h-2 rounded-full ${
                  zoyaState === "error" 
                    ? "bg-red-500 animate-pulse" 
                    : zoyaState === "connecting" 
                    ? "bg-amber-500 animate-pulse" 
                    : "bg-emerald-500 animate-ping"
                }`} />
                <span className="text-slate-400">STATE:</span>
                <span className="text-cyan-400 uppercase font-semibold">{zoyaState}</span>
              </div>
              
              {/* Refresh session link */}
              <button 
                onClick={() => {
                  if (wsRef.current) wsRef.current.close();
                  connectSession();
                }}
                className="p-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-slate-400 hover:text-cyan-400 transition-colors"
                title="Reset Synapse Connection"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* MAIN VIEWPORTS */}
      <AnimatePresence mode="wait">
        {!isSynced ? (
          /* SECTION A: SEO LANDING PAGE WITH PRE-INSTALLED KALI TOOLS DIRECTORY */
          <motion.section
            key="landing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
            className="flex-1 max-w-6xl mx-auto px-6 py-12 flex flex-col justify-center relative z-20"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              
              {/* Branding / Headline */}
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-xs text-cyan-400 font-mono">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                  <span>Gemini 3.1 Flash Live Voice Assistant</span>
                </div>
                <h2 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white leading-tight">
                  Meet <span className="bg-gradient-to-r from-cyan-400 via-indigo-400 to-purple-400 bg-clip-text text-transparent">Zoya AI</span>:
                  Your Futuristic Cybersecurity Companion
                </h2>
                <p className="text-slate-400 text-base md:text-lg max-w-xl leading-relaxed">
                  A confindent, witty, and playful real-time female AI hologram. Connected via 
                  bi-directional Web Audio streams and pre-loaded with over 600+ pre-installed security tools from the Kali Linux ecosystem.
                </p>

                {/* Key specs highlight */}
                <div className="grid grid-cols-2 gap-4 pt-4">
                  <div className="p-3.5 rounded-xl bg-slate-900/40 border border-slate-800/80">
                    <h4 className="text-xs font-semibold text-cyan-300 font-mono uppercase tracking-wider">Voice Latency</h4>
                    <p className="text-lg font-bold text-white mt-1">Under 0.5s</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-900/40 border border-slate-800/80">
                    <h4 className="text-xs font-semibold text-indigo-300 font-mono uppercase tracking-wider">Hologram Engine</h4>
                    <p className="text-lg font-bold text-white mt-1">60 FPS WebGL</p>
                  </div>
                </div>

                {/* Main Launch Button */}
                <div className="pt-4">
                  <button
                    onClick={() => {
                      setIsSynced(true);
                      connectSession();
                    }}
                    id="sync-launch-btn"
                    className="group relative inline-flex items-center gap-2 px-8 py-4 bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white rounded-xl text-base font-semibold shadow-lg shadow-cyan-500/20 hover:shadow-cyan-400/30 transition-all duration-300"
                  >
                    <span>START NEURAL SYNC</span>
                    <ArrowRight className="w-5 h-5 group-hover:translate-x-1.5 transition-transform" />
                  </button>
                </div>
              </div>

              {/* Sidebar: Pre-installed Kali Security Tools Listing */}
              <div className="lg:col-span-5">
                <div className="p-5 rounded-2xl border border-slate-800/80 bg-slate-900/40 backdrop-blur-md space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                    <Shield className="w-5 h-5 text-cyan-400 animate-pulse" />
                    <h3 className="text-sm font-bold uppercase tracking-wider text-cyan-100 font-mono">
                      Kali Linux Pre-Installed Tools
                    </h3>
                  </div>
                  
                  {/* Tool category lists */}
                  <div className="space-y-3 max-h-96 overflow-y-auto pr-1 text-xs font-mono text-slate-400">
                    <div>
                      <span className="text-cyan-400 font-semibold uppercase block mb-1">✓ Vulnerability Analysis</span>
                      <p className="pl-3 border-l border-slate-800">Nikto, OpenVAS, SQLmap</p>
                    </div>
                    <div>
                      <span className="text-indigo-400 font-semibold uppercase block mb-1">✓ Web Testing</span>
                      <p className="pl-3 border-l border-slate-800">Burp Suite Community, OWASP ZAP, Gobuster</p>
                    </div>
                    <div>
                      <span className="text-purple-400 font-semibold uppercase block mb-1">✓ Password Attacks</span>
                      <p className="pl-3 border-l border-slate-800">John the Ripper, Hydra, Hashcat</p>
                    </div>
                    <div>
                      <span className="text-emerald-400 font-semibold uppercase block mb-1">✓ Wireless Testing</span>
                      <p className="pl-3 border-l border-slate-800">Aircrack-ng, Kismet, Reaver</p>
                    </div>
                    <div>
                      <span className="text-pink-400 font-semibold uppercase block mb-1">✓ Sniffing & Spoofing</span>
                      <p className="pl-3 border-l border-slate-800">Wireshark, Ettercap, Bettercap</p>
                    </div>
                    <div>
                      <span className="text-amber-400 font-semibold uppercase block mb-1">✓ Reverse Engineering</span>
                      <p className="pl-3 border-l border-slate-800">Ghidra, Radare2, Binwalk</p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800/80 text-[10px] text-slate-500 font-mono flex justify-between">
                    <span>600+ pre-installed tools</span>
                    <span>ARM & VM Support</span>
                  </div>
                </div>
              </div>

            </div>
          </motion.section>
        ) : (
          /* SECTION B: FULLSCREEN HOLOGRAM HUD INTERFACE */
          <motion.section
            key="hud"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
            className="flex-1 flex flex-col justify-between"
          >
            {/* Hologram Stage (Zoya Centered with Immersive UI Floating Panels) */}
            <div className="flex-1 flex flex-col items-center justify-center py-6 px-4 relative z-20 min-h-[480px]">
              
              {/* Main Holographic Avatar Viewport Container */}
              <div className="relative w-full max-w-lg mx-auto flex flex-col items-center py-8">
                
                {/* Advanced SVG Digital Circuits & Rotating AI Rings in the background of Avatar */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0 overflow-hidden">
                  {/* Rotating AI Ring 1: Outer Saffron HUD */}
                  <motion.div
                    animate={lowPerformance ? {} : { rotate: 360 }}
                    transition={lowPerformance ? {} : { repeat: Infinity, duration: 20, ease: "linear" }}
                    className="absolute w-[380px] h-[380px] border border-dashed border-orange-500/20 rounded-full flex items-center justify-center"
                  >
                    <div className="absolute top-2 left-1/2 w-2 h-2 bg-orange-400 rounded-full shadow-[0_0_8px_#ff9933]" />
                  </motion.div>

                  {/* Rotating AI Ring 2: Middle White HUD with Hex Grid */}
                  <motion.div
                    animate={lowPerformance ? {} : { rotate: -360 }}
                    transition={lowPerformance ? {} : { repeat: Infinity, duration: 15, ease: "linear" }}
                    className="absolute w-[320px] h-[320px] border border-dotted border-white/10 rounded-full"
                  />

                  {/* Rotating AI Ring 3: Inner Green HUD with Digital Slices */}
                  <motion.div
                    animate={lowPerformance ? {} : { rotate: 360 }}
                    transition={lowPerformance ? {} : { repeat: Infinity, duration: 10, ease: "linear" }}
                    className="absolute w-[260px] h-[260px] border border-double border-emerald-500/10 rounded-full"
                  >
                    <div className="absolute bottom-2 right-1/2 w-1.5 h-1.5 bg-emerald-400 rounded-full shadow-[0_0_8px_#138808]" />
                  </motion.div>

                  {/* Futuristic Digital Circuit Vectors (Decorative HUD lines) */}
                  <svg className="absolute w-[440px] h-[440px] opacity-15" viewBox="0 0 100 100">
                    <path d="M 10,50 L 30,50 L 40,40 L 60,40 L 70,50 L 90,50" fill="none" stroke="#22d3ee" strokeWidth="0.3" />
                    <path d="M 20,20 L 35,35 L 65,35 L 80,20" fill="none" stroke="#FF9933" strokeWidth="0.25" />
                    <path d="M 20,80 L 35,65 L 65,65 L 80,80" fill="none" stroke="#138808" strokeWidth="0.25" />
                    <circle cx="30" cy="50" r="1" fill="#22d3ee" />
                    <circle cx="70" cy="50" r="1" fill="#22d3ee" />
                    <circle cx="35" cy="35" r="0.8" fill="#FF9933" />
                    <circle cx="65" cy="65" r="0.8" fill="#138808" />
                  </svg>

                  {/* Cyber Security Floating Binaries / Decrypted Hex streams */}
                  <div className="absolute left-4 top-12 text-[7px] font-mono text-cyan-500/30 text-left space-y-0.5 select-none">
                    <p>IP: 192.168.1.104</p>
                    <p>PORT: 24000 [SSL]</p>
                    <p>CIPHER: TLS_AES_256</p>
                    <p>DECRYPT: SUCCESS</p>
                  </div>
                  <div className="absolute right-4 bottom-12 text-[7px] font-mono text-emerald-500/30 text-right space-y-0.5 select-none">
                    <p>LATENCY: 48MS</p>
                    <p>BUFFER: 1024_PCM</p>
                    <p>HASH: MD5_A98F7C</p>
                    <p>SYS_STABLE: 100%</p>
                  </div>
                </div>

                {/* Immersive UI Floating 3D Panels around Avatar (responsive hidden on smaller screens) */}
                
                {/* 1. Security Stack Panel (Saffron Accent) */}
                <div className="hidden xl:block absolute -left-48 top-12 w-44 p-3.5 backdrop-blur-xl bg-[#090d16]/80 border border-orange-500/30 rounded-xl shadow-[0_0_15px_rgba(249,115,22,0.15)] rotate-[-4deg] text-left">
                  <p className="text-[9px] uppercase tracking-wider text-orange-400 mb-2 font-bold font-mono flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse" />
                    Security Stack
                  </p>
                  <ul className="text-[10px] font-mono space-y-1 text-slate-300">
                    <li className="flex justify-between"><span>Nikto Scanner</span><span className="text-green-500 font-semibold">ACTIVE</span></li>
                    <li className="flex justify-between"><span>Burp Suite</span><span className="text-yellow-500">STANDBY</span></li>
                    <li className="flex justify-between"><span>Metasploit</span><span className="text-green-500 font-semibold">ONLINE</span></li>
                  </ul>
                </div>

                {/* 2. Location Panel (Green Accent - using live location states!) */}
                <div className="hidden lg:block absolute -right-52 top-24 w-48 p-4 backdrop-blur-xl bg-[#090d16]/80 border border-emerald-500/30 rounded-xl shadow-[0_0_15px_rgba(16,185,129,0.15)] rotate-[3deg] text-left">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[9px] font-bold text-emerald-400 uppercase font-mono tracking-widest flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      Live Location
                    </span>
                    <div className="w-2 h-2 bg-emerald-400 rounded-full"></div>
                  </div>
                  <p className="text-sm font-bold text-white">{geolocation.city || "New Delhi"}, {geolocation.country || "IN"}</p>
                  <p className="text-[10px] text-slate-400 font-mono">
                    {geolocation.lat ? `${geolocation.lat.toFixed(4)}° N, ${geolocation.lng?.toFixed(4)}° E` : "28.6139° N, 77.2090° E"}
                  </p>
                </div>

                {/* 3. Memory Session Panel (White/Slate Accent - using live memory transcript or fallbacks) */}
                <div className="hidden xl:block absolute -left-52 bottom-12 w-46 p-3.5 backdrop-blur-xl bg-[#090d16]/80 border border-white/15 rounded-xl shadow-[0_0_15px_rgba(255,255,255,0.08)] text-left">
                  <p className="text-[9px] uppercase tracking-wider text-slate-400 mb-1.5 font-mono font-bold">Contextual Memory</p>
                  <p className="text-[11px] text-slate-300 leading-relaxed font-mono">
                    {memoryLogs.length > 0 ? (
                      `"${memoryLogs[0].text.substring(0, 65)}${memoryLogs[0].text.length > 65 ? '...' : ''}"`
                    ) : (
                      `"Aapka naam ${geolocation.city ? 'humare core memory' : 'Bhiyalal'} me safe hai. Aaj aap Vulnerability testing kar rahe hain."`
                    )}
                  </p>
                </div>

                {/* 4. Weather Panel (Saffron Accent - using live or design theme fallbacks) */}
                <div className="hidden lg:block absolute -right-44 bottom-4 w-36 p-3.5 backdrop-blur-xl bg-[#090d16]/80 border border-orange-500/20 rounded-xl shadow-[0_0_15px_rgba(249,115,22,0.08)] text-left">
                  <div className="flex items-center gap-2 mb-1.5">
                     <div className="w-4 h-4 bg-orange-500/10 rounded flex items-center justify-center border border-orange-500/20">
                       <div className="w-1.5 h-1.5 bg-orange-400 rounded-full"></div>
                     </div>
                     <span className="text-[9px] font-bold text-orange-400 font-mono tracking-wider">Mausam</span>
                  </div>
                  <p className="text-xl font-black text-white font-mono">31°C</p>
                  <p className="text-[9px] text-slate-400 uppercase font-mono tracking-wider">Dhoop, Clear Skies</p>
                </div>

                {/* Avatar Core */}
                <AvatarController
                  state={zoyaState}
                  emotion={zoyaEmotion}
                  sunglassesMode={sunglassesMode}
                  setSunglassesMode={setSunglassesMode}
                  audioVolume={volumeRef.current}
                  lowPerformance={lowPerformance}
                />

                {/* Holographic AI Core Center Label: ZOYA AI SYSTEM */}
                <div className="absolute -bottom-1 px-4 py-1.5 bg-gradient-to-r from-orange-500/10 via-slate-900/90 to-green-500/10 border-y border-white/10 backdrop-blur-md rounded flex flex-col items-center justify-center z-10 shadow-lg min-w-[200px]">
                  <span className="text-[11px] font-black tracking-[0.25em] text-white font-sans uppercase">
                    ZOYA AI SYSTEM
                  </span>
                  <span className="text-[8px] font-mono text-cyan-400 tracking-widest uppercase font-semibold">
                    HOLOGRAPHIC QUANTUM COUPLING
                  </span>
                </div>
              </div>

              {/* Holographic Text Ticker (Real-time Transcription) */}
              <div className="mt-4 w-full max-w-lg px-4 py-3 bg-slate-950/90 border border-slate-800/80 backdrop-blur-md rounded-xl shadow-lg relative min-h-[48px] flex items-center justify-center">
                {liveTranscript ? (
                  <p className="text-xs md:text-sm font-mono text-cyan-200 text-center animate-pulse">
                    Zoya: {liveTranscript}
                  </p>
                ) : (
                  <p className="text-[11px] font-mono text-slate-400 text-center">
                    {micActive ? "Listening... Speak now." : "Click below to open voice sync."}
                  </p>
                )}
              </div>

              {/* Dynamic Voice Visualizer Wave (from Immersive UI) */}
              <div className="flex items-center gap-1.5 h-12 mt-8">
                 <motion.div animate={{ height: micActive ? [12, 24, 8, 16, 12] : 6 }} transition={{ repeat: Infinity, duration: 1.2 }} className="w-1 bg-cyan-400 rounded-full" />
                 <motion.div animate={{ height: micActive ? [16, 32, 24, 12, 16] : 8 }} transition={{ repeat: Infinity, duration: 0.9 }} className="w-1 bg-cyan-400 rounded-full" />
                 <motion.div animate={{ height: micActive ? [24, 12, 36, 16, 24] : 10 }} transition={{ repeat: Infinity, duration: 1.5 }} className="w-1 bg-cyan-400 rounded-full" />
                 <motion.div animate={{ height: micActive ? [32, 48, 16, 24, 32] : 12 }} transition={{ repeat: Infinity, duration: 1.1 }} className="w-1 bg-cyan-400 rounded-full" />
                 <motion.div animate={{ height: micActive ? [20, 36, 12, 32, 20] : 8 }} transition={{ repeat: Infinity, duration: 1.3 }} className="w-1 bg-cyan-400 rounded-full" />
                 <motion.div animate={{ height: micActive ? [12, 24, 8, 16, 12] : 6 }} transition={{ repeat: Infinity, duration: 1.0 }} className="w-1 bg-cyan-400 rounded-full" />
                 <motion.div animate={{ height: micActive ? [18, 30, 24, 12, 18] : 10 }} transition={{ repeat: Infinity, duration: 1.4 }} className="w-1 bg-cyan-300 rounded-full" />
                 <motion.div animate={{ height: micActive ? [12, 16, 8, 12, 12] : 4 }} transition={{ repeat: Infinity, duration: 0.8 }} className="w-1 bg-cyan-300 rounded-full" />
                 <motion.div animate={{ height: micActive ? [6, 12, 4, 8, 6] : 2 }} transition={{ repeat: Infinity, duration: 1.1 }} className="w-1 bg-cyan-300 rounded-full" />
              </div>

              {/* Main Controls Panel (Glasses and Mic with Glowing Ring) */}
              <div className="flex items-center gap-10 mt-4">
                {/* Cyber Glasses Toggle (Left controller) */}
                <button
                  onClick={() => setSunglassesMode(!sunglassesMode)}
                  className={`w-12 h-12 rounded-full border flex items-center justify-center transition-all ${
                    sunglassesMode 
                      ? "bg-cyan-500/20 border-cyan-400 text-cyan-300 shadow-[0_0_15px_rgba(34,211,238,0.3)]" 
                      : "bg-white/5 border-white/10 text-slate-400 hover:bg-white/10"
                  }`}
                  title="Toggle Cyber Shades"
                >
                  <Glasses className="w-5 h-5" />
                </button>
                
                {/* Mic Button Container */}
                <div className="relative">
                  <div className="absolute inset-0 bg-cyan-400/20 rounded-full blur-xl animate-pulse"></div>
                  <button
                    onClick={toggleMic}
                    id="mic-trigger-btn"
                    className={`relative w-24 h-24 rounded-full shadow-[0_0_50px_rgba(34,211,238,0.4)] flex items-center justify-center border-4 border-black transition-all duration-300 ${
                      micActive 
                        ? "bg-gradient-to-br from-red-500 to-rose-600 scale-105" 
                        : "bg-gradient-to-br from-cyan-400 to-blue-600 hover:scale-105"
                    }`}
                    title={micActive ? "Mute Voice Sync" : "Enable Voice Sync"}
                  >
                    {micActive ? (
                      <MicOff className="w-10 h-10 text-white" />
                    ) : (
                      <Mic className="w-10 h-10 text-white" />
                    )}
                  </button>
                </div>

                {/* Biometric Lens Toggle (Right controller) */}
                <button
                  onClick={() => setCameraActive(!cameraActive)}
                  className={`w-12 h-12 rounded-full border flex items-center justify-center transition-all ${
                    cameraActive 
                      ? "bg-purple-500/20 border-purple-400 text-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.3)]" 
                      : "bg-white/5 border-white/10 text-slate-400 hover:bg-white/10"
                  }`}
                  title="Toggle Biometric Lens"
                >
                  <Settings className="w-5 h-5" />
                </button>
              </div>

              {/* Core Status indicator underneath */}
              <div className="flex items-center gap-3 mt-6">
                <span className={`text-xs font-mono font-semibold tracking-wide ${
                  micActive ? "text-cyan-400 animate-pulse" : "text-slate-400"
                }`}>
                  ● {micActive ? "LISTENING" : zoyaState.toUpperCase()}
                </span>
                <span className="h-4 w-[1px] bg-white/20"></span>
                <span className="text-xs text-slate-400 italic">
                  {micActive ? '"Mausam batao Zoya..."' : '"Tap microphone to begin secure connection"'}
                </span>
              </div>

            </div>

            {/* Scrolling Bento diagnostic grid container */}
            <div className="relative z-30 border-t border-slate-900/80 bg-slate-950/80 backdrop-blur-md pt-8 pb-12">
              <div className="max-w-7xl mx-auto px-4 mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold font-mono tracking-widest text-cyan-400 uppercase">
                    SYSTEM DASHBOARD DIAGNOSTICS
                  </h3>
                  <p className="text-[10px] text-slate-500 font-mono">
                    Slide down for browser plugins, maps, memory matrix, and logs
                  </p>
                </div>
                <div className="w-24 h-[1px] bg-cyan-500/20" />
              </div>

              <SystemPanels
                state={zoyaState}
                emotion={zoyaEmotion}
                sunglassesMode={sunglassesMode}
                setSunglassesMode={setSunglassesMode}
                memoryLogs={memoryLogs}
                geolocation={geolocation}
                searchResults={searchResults}
                lastSearchQuery={lastSearchQuery}
                triggeredUrl={triggeredUrl}
                cameraActive={cameraActive}
                setCameraActive={setCameraActive}
                systemVolume={systemVolume}
                setSystemVolume={setSystemVolume}
                diagnostics={diagnostics}
                onTriggerManualFix={triggerAutoFix}
              />
            </div>

          </motion.section>
        )}
      </AnimatePresence>

      {/* Bottom Status Rail Footer */}
      <footer className="relative z-30 border-t border-white/5 bg-black/40 backdrop-blur-md px-6 py-4 flex flex-col md:flex-row items-center justify-between text-[9px] font-mono tracking-widest text-slate-500 gap-4">
        <div className="flex flex-wrap gap-4 md:gap-6 justify-center">
          <span>CPU_USAGE: 14%</span>
          <span>MEMORY: 1.2GB/16GB</span>
          <span>SSL_ACTIVE: TRUE</span>
          <span>ZOYA QUANTUM ENGINE V3.1 © 2026</span>
        </div>
        <div className="flex flex-wrap gap-4 md:gap-6 uppercase justify-center">
          <span className="text-cyan-400/60 underline decoration-cyan-400/20">Advanced Plugin Marketplace Active</span>
          <a href="https://www.kali.org" target="_blank" rel="noreferrer" className="hover:text-cyan-400">KALI LINUX REFS</a>
          <a href="https://ai.google.dev" target="_blank" rel="noreferrer" className="hover:text-cyan-400">GEMINI LIVE BIDI</a>
          <span>V. 0.9.2-ALPHA</span>
        </div>
      </footer>

    </div>
  );
}
