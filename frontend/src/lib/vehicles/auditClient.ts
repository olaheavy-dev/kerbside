import { api } from "@/lib/api/browser";
import type { HelpTopic } from "@/lib/assistant/topics";

export interface DvlaVehicleRecord {
  registrationNumber: string;
  make: string;
  model: string;
  yearOfManufacture: number | null;
  colour: string;
  fuelType: string;
  engineCapacityCc: number | null;
  co2Emissions: number | null;
  euroStatus: string;
  taxStatus: string;
  motStatus: string;
  bodyArchetype: string;
  taxDueDate: string | null;
  motExpiryDate: string | null;
  dateOfLastV5CIssued: string | null;
  markedForExport: boolean | null;
  monthOfFirstRegistration: string | null;
  /** DVLA's type of vehicle. "M1" is a car. */
  typeApproval?: string | null;
}

export interface MotDefect {
  text: string;
  severity: string;
  zone: string;
  /** Set when the tester wrote a note that is not a fault. Absent from an older API. */
  note?: "Information" | "PartNotSeen" | null;
}

export interface MotTestRecord {
  testNumber: string;
  completedDate: string;
  result: string;
  odometerMiles: number;
  defects: MotDefect[];
  expiryDate: string | null;
  odometerUnit: string;
  odometerAvailable: boolean;
  completedAtUtc: string | null;
}

export interface MileageAndUlezReport {
  /** Absent when an older API answers, for example during a deploy. */
  ulezStatus?:
    "Compliant" | "NotCompliant" | "ProbablyCompliant" | "ProbablyNotCompliant" | "Unknown";
  ulezCompliant: boolean;
  ulezReason: string;
  clockingDetected: boolean;
  clockingFlags: string[];
  averageAnnualMiles: number;
}

export interface AuditProvenance {
  vehicleSource: string;
  motSource: string;
  /** When the older of the two records was fetched. Absent for sample cars. */
  fetchedAtUtc?: string | null;
}

export interface VehicleAuditResponse {
  vehicle: DvlaVehicleRecord;
  motHistory: MotTestRecord[];
  /** False when no history was read, so an empty list does not mean there are no tests. */
  motHistoryRead?: boolean;
  verification: MileageAndUlezReport;
  provenance: AuditProvenance;
}

export interface KnowledgeCitation {
  sectionRef: string;
  title: string;
  canonicalUrl: string;
  licence: string;
}

export interface KnowledgeSearchHit {
  sectionRef: string;
  collection: string;
  title: string;
  content: string;
  score: number;
  lexicalRank: number | null;
  semanticRank: number | null;
  citation: KnowledgeCitation;
}

export interface KnowledgeSearchResponse {
  query: string;
  totalChunksIndexed: number;
  hits: KnowledgeSearchHit[];
}

export interface AgentHandoff {
  fromAgent: string;
  toAgent: string;
  toAgentId: string;
  intent: string;
  reasonCode: string;
}

export interface AgentToolReceipt {
  toolName: string;
  succeeded: boolean;
  summary: string;
  executedAt: string;
}

export interface AgentRunEvent {
  runId: string;
  agentName: string;
  type: string;
  occurredAt: string;
  data: Record<string, unknown>;
}

export interface AgentRunResult {
  runId: string;
  handoff: AgentHandoff;
  status: "Completed" | "PolicyBlocked" | "EvidenceUnavailable" | "TopicNeeded" | string;
  summary: string;
  effectiveTools: string[];
  toolReceipts: AgentToolReceipt[];
  citations: KnowledgeCitation[];
  requiresHumanApproval: boolean;
  approvalNote: string | null;
  events: AgentRunEvent[];
  draftLetter: string | null;
  synthesisMode?: string;
  modelId?: string | null;
  verificationPassed?: boolean;
  verificationReasonCode?: string;
}

export interface AgentRunRequestPayload {
  message: string;
  registrationNumber?: string;
  /** Set by a button that says what the person needs, so no AI chooses. */
  topic?: HelpTopic;
}

export class VehicleAuditError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "VehicleAuditError";
    this.status = status;
  }
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as {
      error?: string;
      title?: string;
      errors?: Record<string, string[]>;
    };
    if (payload.error) {
      return payload.error;
    }
    if (payload.errors) {
      const firstError = Object.values(payload.errors).flat()[0];
      if (firstError) {
        return firstError;
      }
    }
    // A server fault carries a title such as "Bad Gateway", which helps nobody.
    if (payload.title && response.status < 500) {
      return payload.title;
    }
  } catch {
    // Keep the fallback message when the response body is not JSON.
  }

  return fallback;
}

const ASSISTANT_FAILED = "Kerbscope could not answer just now. Your car checks are not affected.";

async function assistantErrorMessage(response: Response): Promise<string> {
  return response.status >= 500 ? ASSISTANT_FAILED : parseErrorMessage(response, ASSISTANT_FAILED);
}

export async function fetchVehicleAudit(
  registrationNumber: string,
  signal?: AbortSignal,
): Promise<VehicleAuditResponse> {
  const response = await fetch("/api/v1/vehicles/audit", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ registrationNumber }),
    signal,
  });

  if (!response.ok) {
    const message = await parseErrorMessage(
      response,
      "We could not check this car just now. Try again in a few minutes.",
    );
    throw new VehicleAuditError(message, response.status);
  }

  return (await response.json()) as VehicleAuditResponse;
}

export async function searchKnowledgeBase(
  query: string,
  topK = 3,
  signal?: AbortSignal,
): Promise<KnowledgeSearchResponse> {
  const response = await fetch("/api/v1/knowledge/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, topK }),
    signal,
  });

  if (!response.ok) {
    const message = await parseErrorMessage(
      response,
      "Search did not work just now. Try again in a few minutes.",
    );
    throw new VehicleAuditError(message, response.status);
  }

  return (await response.json()) as KnowledgeSearchResponse;
}

export async function runAssistant(
  payload: AgentRunRequestPayload,
  signal?: AbortSignal,
): Promise<AgentRunResult> {
  const response = await fetch("/api/v1/assistant/run", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const message = await assistantErrorMessage(response);
    throw new VehicleAuditError(message, response.status);
  }

  return (await response.json()) as AgentRunResult;
}

export interface AssistantStreamHandlers {
  onEvent?: (event: AgentRunEvent) => void;
  onTextDelta?: (delta: string) => void;
}

export async function runAssistantStream(
  payload: AgentRunRequestPayload,
  handlers: AssistantStreamHandlers = {},
  signal?: AbortSignal,
): Promise<AgentRunResult> {
  const response = await fetch("/api/v1/assistant/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (response.status === 404 || response.status === 405) {
    return runAssistant(payload, signal);
  }

  if (!response.ok) {
    const message = await assistantErrorMessage(response);
    throw new VehicleAuditError(message, response.status);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream") || !response.body) {
    return (await response.json()) as AgentRunResult;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: AgentRunResult | null = null;

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice("event:".length).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");

    try {
      const parsed = JSON.parse(rawData) as unknown;
      if (eventName === "final-result") {
        finalResult = parsed as AgentRunResult;
        return;
      }

      const evt = parsed as AgentRunEvent;
      handlers.onEvent?.(evt);
      if (eventName === "text-delta" && typeof evt.data?.delta === "string") {
        handlers.onTextDelta?.(evt.data.delta);
      }
    } catch {
      // Ignore malformed SSE frames gracefully.
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const block of parts) {
      if (block.trim()) processBlock(block);
    }
  }

  if (buffer.trim()) {
    processBlock(buffer);
  }

  if (!finalResult) {
    throw new VehicleAuditError(ASSISTANT_FAILED, 502);
  }

  return finalResult;
}

/** The made-up cars to offer: an empty list when real records are used, and null when we cannot tell. */
export async function fetchSamplePlates(signal?: AbortSignal): Promise<string[] | null> {
  try {
    const { data } = await api.GET("/v1/vehicles/sample-cars", { signal });
    return data?.plates ?? null;
  } catch {
    return null;
  }
}
