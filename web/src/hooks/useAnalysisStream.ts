"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getWebSocketURL, requestPositionAnalysis } from "@/lib/api";
import type { AnalysisFrame } from "@/lib/types";

interface StreamOptions {
  fen: string;
  startFen?: string;
  movesUci?: string[];
  gameKey?: string;
  previousFen?: string;
  lastMoveUci?: string;
  depth: number;
  multiPv: number;
  enabled: boolean;
}

export function useAnalysisStream(opts: StreamOptions) {
  const [frame, setFrame] = useState<AnalysisFrame | null>(null);
  const [connected, setConnected] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const activeReqIdRef = useRef<string>("");
  const reqSeqRef = useRef(0);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestOptsRef = useRef(opts);
  latestOptsRef.current = opts;

  const sendAnalyze = useCallback((ws: WebSocket, current: StreamOptions) => {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (!current.enabled) {
      ws.send(JSON.stringify({ type: "stop" }));
      setAnalyzing(false);
      return;
    }

    reqSeqRef.current += 1;
    const reqId = `req-${reqSeqRef.current}`;
    activeReqIdRef.current = reqId;
    setAnalyzing(true);
    setError(null);

    ws.send(
      JSON.stringify({
        type: "analyze",
        requestId: reqId,
        fen: current.fen,
        startFen: current.startFen,
        movesUci: current.movesUci,
        gameKey: current.gameKey,
        previousFen: current.previousFen,
        lastMoveUci: current.lastMoveUci,
        depth: current.depth,
        multiPv: current.multiPv,
      })
    );
  }, []);

  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) {
        return;
      }
      const ws = new WebSocket(getWebSocketURL());
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) {
          ws.close();
          return;
        }
        reconnectAttemptRef.current = 0;
        setConnected(true);
        setError(null);
        ws.send(JSON.stringify({ type: "ping", clientTimeMs: Date.now() }));
        sendAnalyze(ws, latestOptsRef.current);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "pong" && typeof msg.clientTimeMs === "number") {
            setLatencyMs(Math.max(1, Date.now() - msg.clientTimeMs));
            return;
          }
          if (msg.type === "error") {
            if (!msg.requestId || msg.requestId === activeReqIdRef.current) {
              setError(msg.error || "Analysis error");
              setAnalyzing(false);
            }
            return;
          }
          if (msg.type === "frame" && msg.frame) {
            if (!msg.requestId || msg.requestId !== activeReqIdRef.current) {
              return;
            }
            setFrame(msg.frame);
            if (msg.frame.final) {
              setAnalyzing(false);
            }
          }
        } catch {
          setError("Malformed stream payload");
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!unmounted) {
          const attempt = reconnectAttemptRef.current;
          reconnectAttemptRef.current = Math.min(attempt + 1, 6);
          const baseDelay = Math.min(15000, 1000 * Math.pow(1.8, attempt));
          const jitter = Math.floor(Math.random() * 400);
          reconnectTimerRef.current = setTimeout(connect, baseDelay + jitter);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    const pingInterval = setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "ping", clientTimeMs: Date.now() }));
      }
    }, 8000);

    return () => {
      unmounted = true;
      clearInterval(pingInterval);
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [sendAnalyze]);

  const movesKey = opts.movesUci ? opts.movesUci.join(" ") : "";

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendAnalyze(ws, opts);
      return;
    }

    if (!opts.enabled) {
      setAnalyzing(false);
      return;
    }

    let cancelled = false;
    const fallbackTimer = setTimeout(() => {
      if (cancelled) {
        return;
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        return;
      }
      reqSeqRef.current += 1;
      const fallbackReqId = `http-${reqSeqRef.current}`;
      activeReqIdRef.current = fallbackReqId;
      setAnalyzing(true);

      requestPositionAnalysis({
        fen: opts.fen,
        startFen: opts.startFen,
        movesUci: opts.movesUci,
        gameKey: opts.gameKey,
        previousFen: opts.previousFen,
        lastMoveUci: opts.lastMoveUci,
        depth: Math.min(opts.depth, 16),
        multiPv: opts.multiPv,
      })
        .then((res) => {
          if (!cancelled && activeReqIdRef.current === fallbackReqId) {
            setFrame(res);
            setAnalyzing(false);
            setError(null);
          }
        })
        .catch((err) => {
          if (!cancelled && activeReqIdRef.current === fallbackReqId) {
            setError(err instanceof Error ? err.message : "Analysis unavailable");
            setAnalyzing(false);
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
    };
  }, [opts.fen, opts.startFen, movesKey, opts.gameKey, opts.previousFen, opts.lastMoveUci, opts.depth, opts.multiPv, opts.enabled, sendAnalyze]);

  return { frame, connected, analyzing, latencyMs, error };
}
