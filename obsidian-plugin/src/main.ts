import { ItemView, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, normalizePath } from 'obsidian';
import { mountNasab, unmountNasab } from '../../src/embed';
import type { Person } from '../../src/types';
import { computeGenerations } from '../../src/lib/genealogy';
import { useFamilyStore } from '../../src/store/useFamilyStore';

const VIEW_TYPE_NASAB = 'nasab-view';

interface NasabSettings {
  folder: string;
}

const DEFAULT_SETTINGS: NasabSettings = {
  folder: 'Nasab',
};

function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|#^[\]]/g, '').replace(/\s+/g, ' ').trim() || 'بی‌نام';
}

function yamlValue(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '""';
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

/**
 * Nasab 3D Family Tree — Obsidian plugin.
 * Renders the full Nasab experience inside a workspace leaf (offline bundle)
 * and can export the current family as linked Markdown notes in the vault.
 */
export default class NasabPlugin extends Plugin {
  settings: NasabSettings = { ...DEFAULT_SETTINGS };

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_NASAB, (leaf) => new NasabView(leaf, this));

    this.addRibbonIcon('git-fork', 'نَسَب: شجره‌نامه‌ی سه‌بعدی', () => {
      void this.activateView();
    });

    this.addCommand({
      id: 'open-nasab-view',
      name: 'باز کردن شجره‌نامه‌ی سه‌بعدی (نَسَب)',
      callback: () => {
        void this.activateView();
      },
    });

    this.addCommand({
      id: 'export-family-notes',
      name: 'خروجی گرفتن یادداشت‌های خانواده در Vault',
      callback: async () => {
        const count = await this.exportNotesToVault(useFamilyStore.getState().people);
        new Notice(`نَسَب: ${count} یادداشت در پوشه‌ی «${this.settings.folder}» ساخته شد.`);
      },
    });

    this.addSettingTab(new NasabSettingTab(this.app, this));
  }

  onunload(): void {
    unmountNasab();
  }

  async loadSettings(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async activateView(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_NASAB);
    if (existing.length) {
      await workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_NASAB, active: true });
    await workspace.revealLeaf(leaf);
  }

  /**
   * Writes one Markdown note per person with YAML frontmatter and wikilinks to
   * parents, spouses and children. Existing notes with the same name are updated.
   */
  async exportNotesToVault(people: Person[]): Promise<number> {
    const folder = normalizePath(this.settings.folder.trim() || 'Nasab');
    const vault = this.app.vault;
    if (!vault.getAbstractFileByPath(folder)) {
      await vault.createFolder(folder);
    }
    const gens = computeGenerations(people);
    const byId = new Map(people.map((p) => [p.id, p]));
    const fileOf = (id: string) => `${folder}/${safeFileName(byId.get(id)?.name ?? id)}.md`;

    let count = 0;
    for (const p of people) {
      const parents = p.parents.map((id) => byId.get(id)).filter((x): x is Person => Boolean(x));
      const spouses = p.spouses.map((id) => byId.get(id)).filter((x): x is Person => Boolean(x));
      const children = people.filter((c) => c.parents.includes(p.id));

      const lines: string[] = [];
      lines.push('---');
      lines.push(`id: ${yamlValue(p.id)}`);
      lines.push(`name: ${yamlValue(p.name)}`);
      lines.push(`gender: ${p.gender}`);
      lines.push(`generation: ${(gens[p.id] ?? 0) + 1}`);
      lines.push(`birth: ${yamlValue(p.birth)}`);
      lines.push(`death: ${p.death ? yamlValue(p.death) : '""'}`);
      lines.push(`residence: ${yamlValue(p.residence)}`);
      lines.push(`occupation: ${yamlValue(p.occupation)}`);
      lines.push('tags: [nasab, family]');
      lines.push('---');
      lines.push('');
      lines.push(`# ${p.name}`);
      lines.push('');
      if (p.note) {
        lines.push(`> ${p.note}`);
        lines.push('');
      }
      lines.push('## مشخصات');
      lines.push(`- **تولد:** ${p.birth ?? '—'}`);
      lines.push(`- **فوت:** ${p.death ?? 'در قید حیات'}`);
      lines.push(`- **شغل:** ${p.occupation ?? '—'}`);
      lines.push(`- **محل زندگی:** ${p.residence ?? '—'}`);
      lines.push(`- **نسل:** ${(gens[p.id] ?? 0) + 1}`);
      lines.push('');
      if (parents.length) {
        lines.push('## والدین');
        for (const x of parents) lines.push(`- [[${safeFileName(x.name)}]] (${x.gender === 'male' ? 'پدر' : 'مادر'})`);
        lines.push('');
      }
      if (spouses.length) {
        lines.push('## همسر');
        for (const x of spouses) lines.push(`- [[${safeFileName(x.name)}]]`);
        lines.push('');
      }
      if (children.length) {
        lines.push('## فرزندان');
        for (const x of children) lines.push(`- [[${safeFileName(x.name)}]]`);
        lines.push('');
      }
      lines.push('---');
      lines.push('_این یادداشت توسط افزونه‌ی نَسَب ساخته شده است._');
      lines.push('');

      const content = lines.join('\n');
      const existing = vault.getAbstractFileByPath(fileOf(p.id));
      if (existing instanceof TFile) {
        await vault.modify(existing, content);
      } else {
        await vault.create(fileOf(p.id), content);
      }
      count += 1;
    }
    return count;
  }
}

class NasabView extends ItemView {
  private plugin: NasabPlugin;

  constructor(leaf: WorkspaceLeaf, plugin: NasabPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_NASAB;
  }

  getDisplayText(): string {
    return 'نَسَب — شجره‌نامه‌ی سه‌بعدی';
  }

  getIcon(): string {
    return 'git-fork';
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass('nasab-view-content');
    mountNasab(this.contentEl, {
      embedded: true,
      onExportNotes: async (people) => {
        const n = await this.plugin.exportNotesToVault(people);
        new Notice(`نَسَب: ${n} یادداشت در پوشه‌ی «${this.plugin.settings.folder}» ذخیره شد.`);
        return n;
      },
      onNotify: (message, kind) => {
        if (kind === 'error') new Notice(`نَسَب: ${message}`);
      },
    });
  }

  async onClose(): Promise<void> {
    unmountNasab();
    this.contentEl.removeClass('nasab-view-content');
  }
}

class NasabSettingTab extends PluginSettingTab {
  private plugin: NasabPlugin;

  constructor(app: NasabPlugin['app'], plugin: NasabPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName('پوشه‌ی یادداشت‌های خانواده')
      .setDesc('یادداشت‌های Markdown هر فرد (با frontmatter و wikilink) در این پوشه از Vault ساخته می‌شوند.')
      .addText((text) =>
        text
          .setPlaceholder('Nasab')
          .setValue(this.plugin.settings.folder)
          .onChange(async (value) => {
            this.plugin.settings.folder = value.trim() || 'Nasab';
            await this.plugin.saveSettings();
          }),
      );
  }
}
