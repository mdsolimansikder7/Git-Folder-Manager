import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Change } from '../git/gitStatus';

interface Finding {
  path: string;
  reason: string;
}

const SAFE_TEMPLATE = /\.env\.(example|sample|template|dist)$/i;

const NAME_RULES: Array<[RegExp, string]> = [
  [/(^|\/)\.env(\..+)?$/i, 'environment file (.env)'],
  [/\.(pem|key|p12|pfx|jks|keystore|ppk)$/i, 'private key / certificate file'],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, 'SSH private key'],
  [/(^|\/)(credentials|secrets?)(\.[a-z0-9]+)?$/i, 'credentials file'],
  [/(^|\/)\.(npmrc|pypirc|netrc|htpasswd)$/i, 'credentials config file'],
  [/(^|\/)\.aws\/credentials$/i, 'AWS credentials'],
  [/(^|\/)service[-_]?account.*\.json$/i, 'service account key'],
  [/\.tfstate(\.backup)?$/i, 'Terraform state (may contain secrets)']
];

const CONTENT_RULES: Array<[RegExp, string]> = [
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, 'contains a private key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'contains an AWS access key ID'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'contains a GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{22,}\b/, 'contains a GitHub token'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'contains a Slack token'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'contains a Google API key'],
  [/\bsk-[A-Za-z0-9]{32,}\b/, 'contains an API secret key']
];

const MAX_SCAN_BYTES = 1024 * 1024;
const MAX_FILES = 500;

async function scanContent(fullPath: string): Promise<string | undefined> {
  try {
    const stat = await fs.promises.stat(fullPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_SCAN_BYTES) {
      return undefined;
    }
    const buf = await fs.promises.readFile(fullPath);
    if (buf.includes(0)) {
      return undefined; // binary
    }
    const text = buf.toString('utf8');
    for (const [rx, reason] of CONTENT_RULES) {
      if (rx.test(text)) {
        return reason;
      }
    }
  } catch {
    // unreadable files are simply not scanned
  }
  return undefined;
}

export async function findSensitive(root: string, changes: Change[]): Promise<Finding[]> {
  const findings: Finding[] = [];
  let scanned = 0;
  for (const c of changes) {
    if (c.kind === 'Deleted') {
      continue;
    }
    if (!SAFE_TEMPLATE.test(c.path)) {
      const rule = NAME_RULES.find(([rx]) => rx.test(c.path));
      if (rule) {
        findings.push({ path: c.path, reason: rule[1] });
        continue;
      }
    }
    if (scanned++ < MAX_FILES) {
      const reason = await scanContent(path.join(root, ...c.path.split('/')));
      if (reason) {
        findings.push({ path: c.path, reason });
      }
    }
  }
  return findings;
}

/**
 * Warns about sensitive files. Returns the (possibly reduced) list of changes,
 * or undefined if the user cancelled. This check is NOT affected by any "don't ask again"
 * preference; only the explicit showSensitiveFileWarning setting turns it off.
 */
export async function confirmSensitive(root: string, changes: Change[]): Promise<Change[] | undefined> {
  const findings = await findSensitive(root, changes);
  if (findings.length === 0) {
    return changes;
  }
  const shown = findings.slice(0, 10).map((f) => `• ${f.path} — ${f.reason}`);
  if (findings.length > shown.length) {
    shown.push(`…and ${findings.length - shown.length} more`);
  }
  const choice = await vscode.window.showWarningMessage(
    'Warning: sensitive files detected',
    {
      modal: true,
      detail: `The selected changes may contain sensitive information:\n\n${shown.join('\n')}\n\nPushing secrets to GitHub can expose them permanently, even if you delete them later.`
    },
    'Exclude These Files',
    'Push Anyway'
  );
  if (!choice) {
    return undefined;
  }
  if (choice === 'Push Anyway') {
    return changes;
  }
  const flagged = new Set(findings.map((f) => f.path));
  return changes.filter((c) => !flagged.has(c.path));
}
