import * as vscode from 'vscode';
import * as path from 'path';

// ---- Minimal typings for VS Code's built-in Git extension API ----
interface GitChange {
  readonly uri: vscode.Uri;
  readonly status: number;
}
interface GitRepositoryState {
  readonly indexChanges: GitChange[];
  readonly workingTreeChanges: GitChange[];
  readonly untrackedChanges?: GitChange[];
  readonly onDidChange: vscode.Event<void>;
}
interface GitRepository {
  readonly rootUri: vscode.Uri;
  readonly state: GitRepositoryState;
  checkIgnore(paths: string[]): Promise<Set<string>>;
}
interface GitAPI {
  readonly repositories: GitRepository[];
  readonly onDidOpenRepository: vscode.Event<GitRepository>;
}

interface TreeNode {
  uri: vscode.Uri;
  isDir: boolean;
}

// Used only when the Git API cannot tell us what is ignored.
const FALLBACK_HIDDEN = new Set(['.git', 'node_modules', 'out', 'dist', '.dist']);

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  return nodes.sort((a, b) => {
    if (a.isDir !== b.isDir) {
      return a.isDir ? -1 : 1;
    }
    return path.basename(a.uri.fsPath).toLowerCase().localeCompare(path.basename(b.uri.fsPath).toLowerCase());
  });
}

/** Explorer-like folder tree with checkboxes, used to pick what to push. */
class FolderTreeProvider implements vscode.TreeDataProvider<TreeNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  private api: GitAPI | undefined;
  private view: vscode.TreeView<TreeNode> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners: vscode.Disposable[] = [];

  /** fsPaths of every file that git reports as changed. */
  private changed = new Set<string>();
  /** fsPaths the user ticked (files or whole folders). */
  private readonly checked = new Set<string>();
  private showAll = false;

  attach(view: vscode.TreeView<TreeNode>): void {
    this.view = view;
  }

  async init(): Promise<void> {
    try {
      const ext = vscode.extensions.getExtension<any>('vscode.git');
      if (ext) {
        const exports = ext.isActive ? ext.exports : await ext.activate();
        this.api = exports.getAPI(1) as GitAPI;
        this.api.repositories.forEach((r) => this.watch(r));
        this.listeners.push(
          this.api.onDidOpenRepository((r) => {
            this.watch(r);
            this.refresh();
          })
        );
      }
    } catch {
      this.api = undefined;
    }
    this.refresh();
  }

  private watch(repo: GitRepository): void {
    this.listeners.push(repo.state.onDidChange(() => this.refresh()));
  }

  refresh(immediate = false): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    const run = (): void => {
      this.changed = this.collectChanged();
      this.pruneChecked();
      this.updateView();
      this.emitter.fire(undefined);
    };
    if (immediate) {
      run();
    } else {
      this.timer = setTimeout(run, 150);
    }
  }

  setShowAll(value: boolean): void {
    this.showAll = value;
    void vscode.commands.executeCommand('setContext', 'gitFolderManager.showAll', value);
    this.refresh(true);
  }

  private collectChanged(): Set<string> {
    const set = new Set<string>();
    for (const repo of this.api?.repositories ?? []) {
      const all = [...repo.state.indexChanges, ...repo.state.workingTreeChanges, ...(repo.state.untrackedChanges ?? [])];
      all.forEach((c) => set.add(c.uri.fsPath));
    }
    return set;
  }

  /** In "changed only" mode, forget ticks for things that are no longer changed (e.g. after a push). */
  private pruneChecked(): void {
    if (this.showAll) {
      return;
    }
    for (const key of [...this.checked]) {
      const prefix = key + path.sep;
      const stillRelevant = this.changed.has(key) || [...this.changed].some((c) => c.startsWith(prefix));
      if (!stillRelevant) {
        this.checked.delete(key);
      }
    }
  }

  private updateView(): void {
    if (!this.view) {
      return;
    }
    const count = this.changed.size;
    this.view.badge = count > 0 ? { value: count, tooltip: `${count} changed file(s)` } : undefined;
    if (!this.api) {
      this.view.message = 'The built-in Git extension is not available.';
    } else if (!this.showAll && count === 0) {
      this.view.message = 'No changes. Working tree is clean.';
    } else {
      this.view.message = undefined;
    }
    const selected = this.topChecked().length;
    this.view.description = selected > 0 ? `${selected} selected` : undefined;
  }

  // ---- Tree building ----

  private async childrenOf(dir: vscode.Uri): Promise<TreeNode[]> {
    return this.showAll ? this.allChildren(dir) : this.changedChildren(dir);
  }

  private changedChildren(dir: vscode.Uri): TreeNode[] {
    const base = dir.fsPath.endsWith(path.sep) ? dir.fsPath : dir.fsPath + path.sep;
    const found = new Map<string, boolean>(); // name -> isDir
    for (const file of this.changed) {
      if (!file.startsWith(base)) {
        continue;
      }
      const rest = file.slice(base.length);
      const idx = rest.indexOf(path.sep);
      if (idx === -1) {
        found.set(rest, found.get(rest) ?? false);
      } else {
        found.set(rest.slice(0, idx), true);
      }
    }
    return sortNodes(
      [...found].map(([name, isDir]) => ({ uri: vscode.Uri.file(path.join(dir.fsPath, name)), isDir }))
    );
  }

  private async allChildren(dir: vscode.Uri): Promise<TreeNode[]> {
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(dir);
    } catch {
      return [];
    }
    const nodes: TreeNode[] = entries
      .filter(([name]) => name !== '.git')
      .map(([name, type]) => ({
        uri: vscode.Uri.file(path.join(dir.fsPath, name)),
        isDir: (type & vscode.FileType.Directory) !== 0,
      }));
    const ignored = await this.ignoredAmong(nodes.map((n) => n.uri.fsPath));
    return sortNodes(nodes.filter((n) => !ignored.has(n.uri.fsPath)));
  }

  private async ignoredAmong(paths: string[]): Promise<Set<string>> {
    if (paths.length === 0) {
      return new Set();
    }
    const repo = (this.api?.repositories ?? [])
      .filter((r) => paths[0].startsWith(r.rootUri.fsPath))
      .sort((a, b) => b.rootUri.fsPath.length - a.rootUri.fsPath.length)[0];
    if (repo) {
      try {
        return await repo.checkIgnore(paths);
      } catch {
        // fall through to the fallback list
      }
    }
    return new Set(paths.filter((p) => FALLBACK_HIDDEN.has(path.basename(p))));
  }

  // ---- TreeDataProvider ----

  getTreeItem(node: TreeNode): vscode.TreeItem {
    const item = new vscode.TreeItem(
      node.uri,
      node.isDir ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
    );
    item.id = `${this.showAll ? 'all' : 'chg'}:${node.uri.fsPath}`;
    item.contextValue = node.isDir ? 'folder' : 'file';
    item.tooltip = node.uri.fsPath;
    item.checkboxState = this.isChecked(node.uri.fsPath)
      ? vscode.TreeItemCheckboxState.Checked
      : vscode.TreeItemCheckboxState.Unchecked;
    if (!node.isDir) {
      item.command = this.changed.has(node.uri.fsPath)
        ? { command: 'git.openChange', title: 'Open Changes', arguments: [node.uri] }
        : { command: 'vscode.open', title: 'Open File', arguments: [node.uri] };
    }
    return item;
  }

  async getChildren(node?: TreeNode): Promise<TreeNode[]> {
    if (node) {
      return node.isDir ? this.childrenOf(node.uri) : [];
    }
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 1) {
      return this.childrenOf(folders[0].uri);
    }
    return folders.map((f) => ({ uri: f.uri, isDir: true }));
  }

  // ---- Checkbox logic ----

  private isChecked(p: string): boolean {
    let cur = p;
    for (;;) {
      if (this.checked.has(cur)) {
        return true;
      }
      const parent = path.dirname(cur);
      if (parent === cur) {
        return false;
      }
      cur = parent;
    }
  }

  async onCheckbox(items: ReadonlyArray<[TreeNode, vscode.TreeItemCheckboxState]>): Promise<void> {
    for (const [node, state] of items) {
      if (state === vscode.TreeItemCheckboxState.Checked) {
        this.check(node);
      } else {
        await this.uncheck(node);
      }
    }
    this.updateView();
    this.emitter.fire(undefined);
  }

  private check(node: TreeNode): void {
    const key = node.uri.fsPath;
    const prefix = key + path.sep;
    for (const k of [...this.checked]) {
      if (k.startsWith(prefix)) {
        this.checked.delete(k);
      }
    }
    this.checked.add(key);
  }

  private async uncheck(node: TreeNode): Promise<void> {
    const key = node.uri.fsPath;
    const prefix = key + path.sep;
    for (const k of [...this.checked]) {
      if (k === key || k.startsWith(prefix)) {
        this.checked.delete(k);
      }
    }
    // If a parent folder was ticked as a whole, split it so only this item becomes unticked.
    let ancestor: string | undefined;
    let cur = path.dirname(key);
    for (;;) {
      if (this.checked.has(cur)) {
        ancestor = cur;
        break;
      }
      const parent = path.dirname(cur);
      if (parent === cur) {
        break;
      }
      cur = parent;
    }
    if (!ancestor) {
      return;
    }
    this.checked.delete(ancestor);
    let dir = ancestor;
    for (const segment of path.relative(ancestor, key).split(path.sep)) {
      const next = path.join(dir, segment);
      for (const kid of await this.childrenOf(vscode.Uri.file(dir))) {
        if (kid.uri.fsPath !== next) {
          this.checked.add(kid.uri.fsPath);
        }
      }
      dir = next;
    }
  }

  clearChecked(): void {
    this.checked.clear();
    this.updateView();
    this.emitter.fire(undefined);
  }

  /** Ticked paths, without those already covered by a ticked parent folder. */
  topChecked(): string[] {
    return [...this.checked].filter((k) => {
      let cur = path.dirname(k);
      for (;;) {
        if (this.checked.has(cur)) {
          return false;
        }
        const parent = path.dirname(cur);
        if (parent === cur) {
          return true;
        }
        cur = parent;
      }
    });
  }

  // ---- Pushing ----

  private async isDirectory(uri: vscode.Uri): Promise<boolean> {
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      return (stat.type & vscode.FileType.Directory) !== 0;
    } catch {
      return false;
    }
  }

  async pushUris(uris: vscode.Uri[]): Promise<void> {
    if (uris.length === 0) {
      void vscode.window.showInformationMessage('Tick at least one file or folder first.');
      return;
    }
    const first = uris[0];
    if (uris.length === 1) {
      const isRoot = (vscode.workspace.workspaceFolders ?? []).some((f) => f.uri.fsPath === first.fsPath);
      if (isRoot) {
        await vscode.commands.executeCommand('gitFolderManager.pushWorkspace');
        return;
      }
      const command = (await this.isDirectory(first)) ? 'gitFolderManager.pushFolder' : 'gitFolderManager.pushFile';
      await vscode.commands.executeCommand(command, first, [first]);
      return;
    }
    await vscode.commands.executeCommand('gitFolderManager.pushSelected', first, uris);
  }

  async pushChecked(): Promise<void> {
    await this.pushUris(this.topChecked().map((p) => vscode.Uri.file(p)));
  }

  async pushNodes(node: TreeNode | undefined, selected?: TreeNode[]): Promise<void> {
    const nodes = selected && selected.length > 0 ? selected : node ? [node] : [];
    await this.pushUris(nodes.map((n) => n.uri));
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.listeners.forEach((l) => l.dispose());
    this.emitter.dispose();
  }
}

// ---- Actions list ----
interface ActionItem {
  label: string;
  command: string;
  icon: string;
  tooltip: string;
}

const ACTIONS: ActionItem[] = [
  { label: 'Push Workspace', command: 'gitFolderManager.pushWorkspace', icon: 'cloud-upload', tooltip: 'Commit and push the whole workspace' },
  { label: 'Select Repository', command: 'gitFolderManager.selectRepository', icon: 'repo', tooltip: 'Choose a GitHub repository' },
  { label: 'Select Branch', command: 'gitFolderManager.selectBranch', icon: 'git-branch', tooltip: 'Choose the target branch' },
  { label: 'Create Repository', command: 'gitFolderManager.createRepository', icon: 'repo-create', tooltip: 'Create a new GitHub repository' },
  { label: 'Settings', command: 'gitFolderManager.openSettings', icon: 'gear', tooltip: 'Open extension settings' },
  { label: 'Reset Dialog Preferences', command: 'gitFolderManager.resetDialogPreferences', icon: 'discard', tooltip: 'Show all dialogs again' },
];

class ActionsProvider implements vscode.TreeDataProvider<ActionItem> {
  getTreeItem(item: ActionItem): vscode.TreeItem {
    const treeItem = new vscode.TreeItem(item.label, vscode.TreeItemCollapsibleState.None);
    treeItem.iconPath = new vscode.ThemeIcon(item.icon);
    treeItem.tooltip = item.tooltip;
    treeItem.command = { command: item.command, title: item.label };
    return treeItem;
  }

  getChildren(): ActionItem[] {
    return ACTIONS;
  }
}

export function registerManagerView(context: vscode.ExtensionContext): void {
  const tree = new FolderTreeProvider();
  const view = vscode.window.createTreeView<TreeNode>('gitFolderManager.changes', {
    treeDataProvider: tree,
    showCollapseAll: true,
    canSelectMany: true,
  });
  tree.attach(view);
  void vscode.commands.executeCommand('setContext', 'gitFolderManager.showAll', false);

  context.subscriptions.push(
    view,
    tree,
    view.onDidChangeCheckboxState((e) => void tree.onCheckbox(e.items)),
    vscode.window.registerTreeDataProvider('gitFolderManager.actions', new ActionsProvider()),
    vscode.commands.registerCommand('gitFolderManager.refreshChanges', () => tree.refresh(true)),
    vscode.commands.registerCommand('gitFolderManager.pushChecked', () => tree.pushChecked()),
    vscode.commands.registerCommand('gitFolderManager.pushTreeNode', (node?: TreeNode, selected?: TreeNode[]) =>
      tree.pushNodes(node, selected)
    ),
    vscode.commands.registerCommand('gitFolderManager.clearChecked', () => tree.clearChecked()),
    vscode.commands.registerCommand('gitFolderManager.showAllFiles', () => tree.setShowAll(true)),
    vscode.commands.registerCommand('gitFolderManager.showChangedOnly', () => tree.setShowAll(false))
  );

  void tree.init();
}