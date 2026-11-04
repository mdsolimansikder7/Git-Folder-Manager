import * as path from 'path';
import * as vscode from 'vscode';
import { Change } from '../git/gitStatus';
import { getSettings, isSuppressed, suppress } from '../settings/configuration';

const HISTORY_KEY = 'gfm.commitHistory';
const MAX_HISTORY = 15;

export function getHistory(ctx: vscode.ExtensionContext): string[] {
  return ctx.globalState.get<string[]>(HISTORY_KEY, []);
}

export async function rememberMessage(ctx: vscode.ExtensionContext, message: string): Promise<void> {
  const next = [message, ...getHistory(ctx).filter((m) => m !== message)].slice(0, MAX_HISTORY);
  await ctx.globalState.update(HISTORY_KEY, next);
}

export function suggestMessage(changes: Change[]): string {
  const verb = (k: Change['kind']): string =>
    k === 'Deleted' ? 'Remove' : k === 'Renamed' ? 'Rename' : k === 'Modified' ? 'Update' : 'Add';
  if (changes.length === 1) {
    return `${verb(changes[0].kind)} ${path.posix.basename(changes[0].path)}`;
  }
  const kinds = new Set(changes.map((c) => c.kind));
  const v = kinds.size === 1 ? verb(changes[0].kind) : 'Update';
  return `${v} ${changes.length} files`;
}

interface MessageItem extends vscode.QuickPickItem {
  message: string;
}

/**
 * Commit message prompt: type a message, or pick the suggestion / a previous message.
 * An empty message cannot be submitted. Returns undefined if the user cancels.
 * If "don't ask again" was chosen, the default message is returned without prompting.
 */
export async function askCommitMessage(
  ctx: vscode.ExtensionContext,
  changes: Change[]
): Promise<string | undefined> {
  const suggestion = getSettings().defaultCommitMessage || suggestMessage(changes);
  if (isSuppressed('commitConfirmation')) {
    return suggestion;
  }

  const history = getHistory(ctx).filter((m) => m !== suggestion);
  const base: MessageItem[] = [
    { label: suggestion, description: 'suggested', message: suggestion },
    ...history.map((m) => ({ label: m, description: 'previous', message: m }))
  ];

  return new Promise<string | undefined>((resolve) => {
    const qp = vscode.window.createQuickPick<MessageItem>();
    let settled = false;
    const finish = (value: string | undefined): void => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
      qp.dispose();
    };

    qp.title = 'Git Folder Manager — Commit Message';
    qp.placeholder = `Type a commit message for ${changes.length} change(s), or pick one below`;
    qp.ignoreFocusOut = true;
    qp.matchOnDescription = false;
    qp.items = base;
    qp.buttons = [
      {
        iconPath: new vscode.ThemeIcon('bell-slash'),
        tooltip: "Don't ask again — always use the default commit message"
      }
    ];

    qp.onDidChangeValue((value) => {
      const typed = value.trim();
      qp.items = typed
        ? [{ label: typed, description: 'use this message', alwaysShow: true, message: typed }, ...base]
        : base;
      qp.activeItems = [qp.items[0]];
    });
    qp.onDidAccept(() => {
      const picked = qp.selectedItems[0] ?? qp.activeItems[0];
      const message = picked?.message.trim();
      if (message) {
        finish(message);
      }
    });
    qp.onDidTriggerButton(async () => {
      await suppress('commitConfirmation');
      void vscode.window.showInformationMessage(
        'Future pushes will use the default commit message. Undo this with "Git Folder Manager: Reset Dialog Preferences".'
      );
      finish(suggestion);
    });
    qp.onDidHide(() => finish(undefined));
    qp.show();
  });
}
