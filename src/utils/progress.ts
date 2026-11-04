import * as vscode from 'vscode';
import { getSettings } from '../settings/configuration';

export type Report = (message: string) => void;

/**
 * Runs `task` with a progress indicator. When `cancellable`, the user can cancel and the
 * task receives an aborted AbortSignal. With showProgress off, a status bar message is used.
 */
export async function runWithProgress<T>(
  title: string,
  cancellable: boolean,
  task: (report: Report, signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();

  if (!getSettings().showProgress) {
    const handle = vscode.window.setStatusBarMessage(`$(sync~spin) Git Folder Manager: ${title}`);
    try {
      return await task(() => undefined, controller.signal);
    } finally {
      handle.dispose();
    }
  }

  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Git Folder Manager: ${title}`,
      cancellable
    },
    (progress, token) => {
      token.onCancellationRequested(() => controller.abort());
      return task((message) => progress.report({ message }), controller.signal);
    }
  );
}
