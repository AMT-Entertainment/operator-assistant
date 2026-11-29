export interface FirewallRuleStatus {
  name: string;
  supported: boolean;
  present: boolean;
  enabled: boolean | null;
  profile: string | null;
  raw: string;
  checkedAt?: string;
}

export interface StartupDiagnostics {
  appVersion: string;
  platform: string;
  port: number;
  loopbackReachable: boolean;
  health?: "ready" | "starting" | "unreachable" | "unknown";
  firewallRule: FirewallRuleStatus;
  manifestUrl?: string;
  serverBundleExists?: boolean;
  suggestions?: string[];
}

export interface FirewallFixResult {
  ok: boolean;
  method: "netsh" | "powershell-runas" | "unsupported";
  message: string;
  detail: string;
  rule?: FirewallRuleStatus;
}
