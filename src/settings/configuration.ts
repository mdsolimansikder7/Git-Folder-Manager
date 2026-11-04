import * as vscode from 'vscode';

const SECTION = 'gitFolderManager';

export type DontAskKey =
  | 'pushConfirmation'
  | 'repositorySelection'
  | 'commitConfirmation'
  | 'permissionReminder';

const DONT_ASK_KEYS: DontAskKey[] = [
  'pushConfirmation',
  'repositorySelection',
  'commitConfirmation',
  'permissionReminder'
];

export interface Settings {
  confirmBeforePush: boolean;
  defaultBranch: string;
  defaultCommitMessage: string;
  autoStageSelectedFiles: boolean;
  showProgress: boolean;
  rememberRepository: boolean;
  showSensitiveFileWarning: boolean;
  enableFilePush: boolean;
  enableFolderPush: boolean;
  enableMultiSelectPush: boolean;
}

export function getSettings(): Settings {
  const c = vscode.workspace.getConfiguration(SECTION);
  return {
    confirmBeforePush: c.get<boolean>('confirmBeforePush', true),
    defaultBranch: c.get<string>('defaultBranch', '').trim(),
    defaultCommitMessage: c.get<string>('defaultCommitMessage', '').trim(),
    autoStageSelectedFiles: c.get<boolean>('autoStageSelectedFiles', true),
    showProgress: c.get<boolean>('showProgress', true),
    rememberRepository: c.get<boolean>('rememberRepository', true),
    showSensitiveFileWarning: c.get<boolean>('showSensitiveFileWarning', true),
    enableFilePush: c.get<boolean>('enableFilePush', true),
    enableFolderPush: c.get<boolean>('enableFolderPush', true),
    enableMultiSelectPush: c.get<boolean>('enableMultiSelectPush', true)
  };
}

export function isSuppressed(key: DontAskKey): boolean {
  return vscode.workspace.getConfiguration(SECTION).get<boolean>(`dontAskAgain.${key}`, false);
}

export async function suppress(key: DontAskKey): Promise<void> {
  await vscode.workspace
    .getConfiguration(SECTION)
    .update(`dontAskAgain.${key}`, true, vscode.ConfigurationTarget.Global);
}

export async function resetDontAskAgain(): Promise<void> {
  const c = vscode.workspace.getConfiguration(SECTION);
  for (const key of DONT_ASK_KEYS) {
    // Clear user-level and workspace-level values so the default (false) applies again.
    await c.update(`dontAskAgain.${key}`, undefined, vscode.ConfigurationTarget.Global);
    if (vscode.workspace.workspaceFolders?.length) {
      await c.update(`dontAskAgain.${key}`, undefined, vscode.ConfigurationTarget.Workspace);
    }
  }
}
