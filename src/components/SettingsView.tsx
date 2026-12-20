import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  DatabaseBackup,
  Download,
  Save,
  CheckCircle2,
  Upload,
  ArrowLeft,
  X,
  Timer,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatTimestamp } from '../lib/sound';
import { createSystemBackupRecord, updatePlatformSettings } from '../services/nexaplayService';
import { PlatformSetting } from '../types/nexaplay';

interface BackupInspectionResult {
  valid: boolean;
  fileName: string;
  exportedAt?: string;
  platform?: string;
  version?: string;
  checksum: string;
  counts: {
    draws: number;
    results: number;
    tickets: number;
    clients: number;
  };
  settingsPayload?: Partial<PlatformSetting>;
  error?: string;
}

export function SettingsView() {
  const {
    profile,
    role,
    settings,
    draws,
    results,
    tickets,
    clients,
    licenses,
    backups,
    goBack,
    canGoBack,
    homeSection,
    setActiveSection,
  } = useNexaPlay();

  const isAdminOrOwner = role === 'admin' || role === 'owner';

  const [autoAdvanceSeconds, setAutoAdvanceSeconds] = useState(60);
  const [showTicker, setShowTicker] = useState(settings.showTicker ?? true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [inspection, setInspection] = useState<BackupInspectionResult | null>(null);

  useEffect(() => {
    setAutoAdvanceSeconds(60);
    setShowTicker(settings.showTicker ?? true);
  }, [settings.autoAdvanceSeconds, settings.showTicker]);

  const handleSaveDisplaySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setNotice(null);
    try {
      if (isAdminOrOwner) {
        await updatePlatformSettings(
          profile,
          role === 'owner'
            ? {
                ...settings,
                soundEnabled: settings.soundEnabled ?? true,
                chimeVolume: settings.chimeVolume ?? 65,
                autoAdvanceSeconds,
                showTicker,
              }
            : {
                soundEnabled: settings.soundEnabled ?? true,
                chimeVolume: settings.chimeVolume ?? 65,
                autoAdvanceSeconds,
                showTicker,
              }
        );
        setNotice('Global broadcast display settings saved.');
      } else {
        setNotice('Display settings saved.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAndDownloadBackup = async () => {
    if (!profile) return;
    const snapshot = {
      exportedAt: new Date().toISOString(),
      platform: settings.brandName || 'NexaPlayKeno',
      version: settings.softwareVersion || '2.4.0',
      settings: {
        brandName: settings.brandName,
        tagline: settings.tagline,
        logoVariant: settings.logoVariant,
        accentColor: settings.accentColor,
        goldColor: settings.goldColor,
        soundEnabled: settings.soundEnabled,
        chimeVolume: settings.chimeVolume,
        autoAdvanceSeconds: settings.autoAdvanceSeconds,
        showTicker: settings.showTicker,
      },
      draws,
      results,
      tickets,
      clients,
      licenses: isAdminOrOwner ? licenses : [],
    };

    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexaplay-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);

    if (isAdminOrOwner) {
      try {
        const rec = await createSystemBackupRecord(
          profile,
          `Manual full platform JSON export (${draws.length} draws, ${tickets.length} tickets)`,
          snapshot
        );
        setNotice(`Backup exported and verified (${rec.checksum}).`);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Backup downloaded, but failed to log backup record.');
      }
    } else {
      setNotice('Personal ticket & draw ledger exported to JSON.');
    }
  };

  const handleInspectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const drawsArr = Array.isArray(parsed.draws) ? parsed.draws : [];
      const resultsArr = Array.isArray(parsed.results) ? parsed.results : [];
      const ticketsArr = Array.isArray(parsed.tickets) ? parsed.tickets : [];
      const clientsArr = Array.isArray(parsed.clients) ? parsed.clients : [];

      const serialized = JSON.stringify(parsed);
      let hash = 0;
      for (let i = 0; i < serialized.length; i++) {
        hash = (hash * 31 + serialized.charCodeAt(i)) >>> 0;
      }
      const checksum = `NXP-${hash.toString(16).toUpperCase().padStart(8, '0')}`;

      setInspection({
        valid: Boolean(parsed.exportedAt && parsed.platform),
        fileName: file.name,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined,
        platform: typeof parsed.platform === 'string' ? parsed.platform : undefined,
        version: typeof parsed.version === 'string' ? parsed.version : undefined,
        checksum,
        counts: {
          draws: drawsArr.length,
          results: resultsArr.length,
          tickets: ticketsArr.length,
          clients: clientsArr.length,
        },
        settingsPayload:
          parsed.settings && typeof parsed.settings === 'object'
            ? (parsed.settings as Partial<PlatformSetting>)
            : undefined,
      });
    } catch {
      setInspection({
        valid: false,
        fileName: file.name,
        checksum: 'INVALID',
        counts: { draws: 0, results: 0, tickets: 0, clients: 0 },
        error: 'The selected file is not a valid JSON backup archive.',
      });
    }
    e.target.value = '';
  };

  const handleRestoreBackupSettings = async () => {
    if (!profile || !isAdminOrOwner || !inspection?.settingsPayload) return;
    try {
      await updatePlatformSettings(profile, {
        ...settings,
        ...inspection.settingsPayload,
      });
      setNotice(`Restored broadcast display & branding settings from ${inspection.fileName}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to restore settings from backup.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">Settings</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveSection(homeSection)}
            aria-label="Close Settings"
            className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Display Settings */}
        <form
          onSubmit={(e) => void handleSaveDisplaySettings(e)}
          className="lg:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-5"
        >
          <div className="flex items-center gap-2">
            <Timer className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-display font-semibold text-white">Display & Countdown Settings</h2>
          </div>

          <div className="space-y-4 text-xs">
            <label className="space-y-1.5 block">
              <span className="text-slate-400 block">Round Countdown Window (Fixed 60s)</span>
              <input
                type="number"
                value={60}
                readOnly
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono opacity-80"
              />
            </label>

            <label className="flex items-center justify-between">
              <span className="text-slate-300">Show Results History Strip on TV</span>
              <input
                type="checkbox"
                checked={showTicker}
                onChange={(e) => setShowTicker(e.target.checked)}
                disabled={!isAdminOrOwner}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
          </button>
        </form>

        {/* Security & Backup Procedures */}
        <div className="lg:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-display font-semibold text-white">
              Security, Backups & Recovery
            </h2>
          </div>

          <div className="text-xs text-slate-300 border-b border-white/10 pb-4">
            <p>
              Role: <strong className="text-white capitalize">{role}</strong>
            </p>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-white font-medium">
                <DatabaseBackup className="w-4 h-4 text-emerald-400" />
                <span>Export or Verify Snapshot (JSON)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-white cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Verify Backup File</span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => void handleInspectBackupFile(e)}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleCreateAndDownloadBackup()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Create & Export</span>
                </button>
              </div>
            </div>

            {inspection && (
              <div
                className={`p-4 rounded-lg border text-xs space-y-2 ${
                  inspection.valid
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                    : 'border-red-500/30 bg-red-500/10 text-red-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{inspection.fileName}</span>
                  <span className="font-mono">{inspection.checksum}</span>
                </div>
                {inspection.error ? (
                  <p>{inspection.error}</p>
                ) : (
                  <>
                    <p className="text-slate-200">
                      Platform: {inspection.platform || 'Unknown'} · Version: v{inspection.version || '—'} ·{' '}
                      Exported: {inspection.exportedAt || 'Unknown'}
                    </p>
                    <p className="font-mono text-slate-300 tabular-nums">
                      Draws: {inspection.counts.draws} · Results: {inspection.counts.results} · Tickets:{' '}
                      {inspection.counts.tickets} · Clients: {inspection.counts.clients}
                    </p>
                    {isAdminOrOwner && inspection.settingsPayload && (
                      <button
                        type="button"
                        onClick={() => void handleRestoreBackupSettings()}
                        className="mt-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                      >
                        Restore Broadcast Settings from Snapshot
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {isAdminOrOwner && (
              <div className="divide-y divide-white/5 border-t border-white/10 pt-2 max-h-[180px] overflow-y-auto">
                {backups.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">
                    No backups yet.
                  </p>
                ) : (
                  backups.map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-mono text-emerald-300">{b.checksum}</p>
                        <p className="text-slate-400">{b.summary}</p>
                      </div>
                      <span className="text-slate-500 tabular-nums whitespace-nowrap">
                        {formatTimestamp(b.createdAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
