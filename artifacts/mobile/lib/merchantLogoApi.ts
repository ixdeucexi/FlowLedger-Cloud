import { apiFetch } from "@/lib/api";
import { DEV_DEMO_USER_ID } from "@/lib/demoMode";
import { supabase } from "@/lib/supabase";

export type MerchantLogo = {
  id: string;
  name: string;
  image: string | null;
  status: "pending" | "approved" | "rejected" | "removed" | "withdrawn";
  createdAt: string;
};

type LogoScope = "catalog" | "mine" | "queue";
type LogoPage = { logos: MerchantLogo[]; next: string | null };

const invalidResponse = "The logo library returned an unexpected response. Please try again.";
const pngPrefix = "data:image/png;base64,";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function accessToken(userId: string) {
  if (!userId || userId === DEV_DEMO_USER_ID) throw new Error("Sign in to use the logo library.");
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token || session.user.id !== userId || session.user.is_anonymous) {
    throw new Error("Your account changed. Reopen the logo library and try again.");
  }
  return session.access_token;
}

async function request(userId: string, body: Record<string, string>, signal?: AbortSignal) {
  const token = await accessToken(userId);
  if (signal?.aborted) throw new Error("Logo request cancelled.");
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 25_000);
  try {
    const response = await apiFetch("/api/feedback", {
      method: "POST",
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    // Do not return a previous account's inbox after a sign-out or user switch.
    await accessToken(userId);
    if (!response.ok || payload?.ok !== true) {
      throw new Error(typeof payload?.message === "string" ? payload.message : "Could not update the logo library.");
    }
    return payload;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

// Only display the server's bounded, re-encoded PNG. In particular, a catalog
// response must never cause a device to fetch a remote image URL.
function logoRow(row: MerchantLogo, scope: LogoScope): MerchantLogo {
  const { id, name, image, status, createdAt } = row ?? {};
  if (typeof id !== "string" || !uuid.test(id) || typeof name !== "string" || !name.trim() ||
      typeof createdAt !== "string" || !["approved", "pending", "withdrawn", "rejected", "removed"].includes(status) ||
      (scope === "catalog" && status !== "approved") || (scope === "queue" && status !== "pending")) {
    throw new Error(invalidResponse);
  }
  const active = status === "approved" || status === "pending";
  if (active && (typeof image !== "string" || image.length > pngPrefix.length + 65_536 ||
      !image.startsWith(pngPrefix + "iVBORw0KGgo") || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.slice(pngPrefix.length)))) {
    throw new Error(invalidResponse);
  }
  return { id, name, image: active ? image : null, status, createdAt };
}

export async function listMerchantLogos(
  userId: string,
  scope: LogoScope,
  after?: string,
  signal?: AbortSignal,
): Promise<LogoPage> {
  const { logos, next } = await request(userId, {
    action: `logo_${scope}`,
    ...(after ? { after } : {}),
  }, signal);
  if (!Array.isArray(logos) || logos.length > 30 ||
      (next !== null && (typeof next !== "string" || !uuid.test(next) || !logos.length || (after && next <= after)))) {
    throw new Error(invalidResponse);
  }
  return { logos: logos.map(row => logoRow(row, scope)), next };
}

export async function loadApprovedLogos(userId: string, signal: AbortSignal): Promise<MerchantLogo[]> {
  const result: MerchantLogo[] = [];
  let after: string | undefined;
  do {
    const page = await listMerchantLogos(userId, "catalog", after, signal);
    result.push(...page.logos);
    after = page.next ?? undefined;
  } while (after);
  return result;
}

export async function submitMerchantLogo(userId: string, name: string, image: string): Promise<void> {
  await request(userId, { action: "logo_submit", name: name.trim(), image });
}

export async function changeMerchantLogo(
  userId: string,
  action: "approve" | "reject" | "remove" | "withdraw",
  id: string,
): Promise<void> {
  await request(userId, { action: `logo_${action}`, id });
}
