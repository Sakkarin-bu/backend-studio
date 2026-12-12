import type { MockApiRequest, MockApiResponse, TraceStep } from "@/types/studio";
import { executeMockRequest, type ExecutorContext } from "@/lib/engine/request-executor";
import { makeId } from "@/lib/utils";

export const MOCK_CHANNEL = "backend-studio-mock-v1";

export interface ServiceWorkerStatus {
  supported: boolean;
  registered: boolean;
  controlled: boolean;
  error?: string;
}

type Provider = () => ExecutorContext | Promise<ExecutorContext>;
type Completion = (response: MockApiResponse, request: MockApiRequest) => void;

let channel: BroadcastChannel | null = null;
let completion: Completion | null = null;
let provider: Provider | null = null;
const responseCache = new Map<string, MockApiResponse>();

function rememberResponse(id: string, response: MockApiResponse): void {
  responseCache.set(id, response);
  if (responseCache.size > 30) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
}

export function takeCachedResponse(id: string): MockApiResponse | null {
  const response = responseCache.get(id);
  if (response) responseCache.delete(id);
  return response ?? null;
}

export function isServiceWorkerControlled(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller);
}

export async function prepareServiceWorker(): Promise<ServiceWorkerStatus> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return {
      supported: false,
      registered: false,
      controlled: false,
      error: "Service workers are not supported in this browser.",
    };
  }
  try {
    await navigator.serviceWorker.register("/mock-sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    let controlled = Boolean(navigator.serviceWorker.controller);
    if (!controlled) {
      controlled = await new Promise<boolean>((resolve) => {
        const timeout = window.setTimeout(() => resolve(Boolean(navigator.serviceWorker.controller)), 2500);
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => {
            window.clearTimeout(timeout);
            resolve(true);
          },
          { once: true },
        );
      });
    }
    return { supported: true, registered: true, controlled };
  } catch (error) {
    return {
      supported: true,
      registered: false,
      controlled: false,
      error: error instanceof Error ? error.message : "Service worker registration failed.",
    };
  }
}

function syntheticError(error: unknown): MockApiResponse {
  const message = error instanceof Error ? error.message : String(error);
  const trace: TraceStep[] = [
    {
      id: makeId("trace"),
      at: new Date().toISOString(),
      phase: "error",
      message,
      status: "error",
    },
  ];
  return {
    status: 500,
    statusText: "Internal Server Error",
    headers: { "content-type": "application/json; charset=utf-8", "x-mock-api": "1" },
    body: { error: { code: "bridge_error", message } },
    sql: [],
    trace,
    durationMs: 0,
    mutated: false,
    mocked: true,
    transport: "direct",
  };
}

export function startMockBridge(
  contextProvider: Provider,
  onComplete: Completion,
): void {
  if (channel) return;
  provider = contextProvider;
  completion = onComplete;
  channel = new BroadcastChannel(MOCK_CHANNEL);
  channel.onmessage = async (event: MessageEvent) => {
    const message = event.data as
      | {
          type: "request";
          id: string;
          payload: {
            method: string;
            url: string;
            headers?: Record<string, string>;
            body?: string | null;
          };
        }
      | undefined;
    if (!message || message.type !== "request" || !provider) return;

    let parsedBody: unknown = undefined;
    if (message.payload.body && message.payload.body.length > 0) {
      try {
        parsedBody = JSON.parse(message.payload.body);
      } catch {
        parsedBody = message.payload.body;
      }
    }

    const request: MockApiRequest = {
      method: message.payload.method as MockApiRequest["method"],
      path: message.payload.url,
      headers: message.payload.headers,
      body: parsedBody,
    };

    let response: MockApiResponse;
    try {
      const context = await provider();
      response = await executeMockRequest(request, context);
      response = {
        ...response,
        transport: "service-worker",
        headers: { ...response.headers, "x-mock-request-id": message.id, "x-mock-transport": "service-worker" },
      };
    } catch (error) {
      response = syntheticError(error);
      response.headers = { ...response.headers, "x-mock-request-id": message.id };
    }

    rememberResponse(message.id, response);
    completion?.(response, request);
    channel?.postMessage({ type: "response", id: message.id, payload: response });
  };
}

export function stopMockBridge(): void {
  channel?.close();
  channel = null;
  provider = null;
  completion = null;
}

export async function executeDirectRequest(
  request: MockApiRequest,
  contextProvider: Provider,
  onComplete?: Completion,
): Promise<MockApiResponse> {
  let response: MockApiResponse;
  try {
    const context = await contextProvider();
    response = await executeMockRequest(request, context);
    response = { ...response, transport: "direct", headers: { ...response.headers, "x-mock-transport": "direct" } };
  } catch (error) {
    response = syntheticError(error);
  }
  if (onComplete) onComplete(response, request);
  return response;
}
