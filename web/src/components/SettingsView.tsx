"use client";

import { Grid2X2, Cpu, Globe, Swords } from "lucide-react";
import { BOARD_THEMES, DEFAULT_PREFERENCES, type Preferences } from "@/lib/preferences";
import { CustomSelect } from "./CustomSelect";

interface SettingsViewProps {
  values: Preferences;
  status: "local" | "loading" | "saving" | "saved" | "offline";
  accountName?: string;
  onOpenAccount: () => void;
  onChange: (values: Partial<Preferences>) => void;
  onOpenOnboarding: () => void;
}

type ToggleKey = { [K in keyof Preferences]: Preferences[K] extends boolean ? K : never }[keyof Preferences];

export function SettingsView({ values, status, accountName, onOpenAccount, onChange, onOpenOnboarding }: SettingsViewProps) {
  const uz = values.lang === "uz";
  const tr = (from: string, to: string) => uz ? from : to;
  const statusText = {
    local: tr("Shu qurilmada saqlanadi", "Saved on this device"),
    loading: tr("Sozlamalar yuklanmoqda…", "Loading preferences…"),
    saving: tr("Saqlanmoqda…", "Saving…"),
    saved: tr("Hisobga saqlandi", "Saved to your account"),
    offline: tr("Qurilmaga saqlandi. Qayta sinxronlanadi.", "Saved locally. Sync will retry."),
  };

  function toggle(key: ToggleKey, label: string) {
    return <label className="settings-row" key={key}><span>{label}</span>
      <input type="checkbox" checked={values[key]} onChange={(event) => onChange({ [key]: event.target.checked })} />
    </label>;
  }

  function select<K extends keyof Preferences>(key: K, label: string, options: readonly (readonly [Preferences[K], string])[]) {
    return <div className="settings-row" key={key}><span>{label}</span>
      <CustomSelect<string>
        ariaLabel={label}
        size="compact"
        align="right"
        value={String(values[key])}
        onChange={(nextValue) => {
          const entry = options.find(([value]) => String(value) === nextValue);
          if (entry) onChange({ [key]: entry[0] });
        }}
        options={options.map(([value, name]) => ({ value: String(value), label: name }))}
      />
    </div>;
  }

  return (
    <main className="analysis-scroll">
      <div className="settings-workspace">
        <header className="settings-heading">
          <div>
            <h1>{tr("Sozlamalar", "Settings")}</h1>
            <p role="status" data-save-status={status}>{statusText[status]}</p>
          </div>
          <button className="analysis-button" type="button" onClick={onOpenAccount}>
            {accountName || tr("Hisobga kirish", "Sign in")}
          </button>
        </header>

        <div className="settings-grid">
          <section className="settings-card">
            <h2><Grid2X2 aria-hidden="true" />{tr("Shaxmat doskasi", "Chessboard")}</h2>
            <fieldset className="settings-themes">
              <legend>{tr("Doska ranglari", "Board colors")}</legend>
              {(Object.keys(BOARD_THEMES) as Preferences["theme"][]).map((theme) => {
                const [light, dark] = BOARD_THEMES[theme];
                const name = { mira: tr("Binafsha", "Violet"), slate: tr("Ko‘kimtir", "Slate"), walnut: tr("Yog‘och", "Walnut") }[theme];
                return <button key={theme} type="button" className="settings-theme" aria-pressed={values.theme === theme}
                  onClick={() => onChange({ theme })}>
                  <span aria-hidden="true" style={{ background: `conic-gradient(${dark} 25%, ${light} 0 50%, ${dark} 0 75%, ${light} 0)` }} />
                  {name}
                </button>;
              })}
            </fieldset>
            {select("orientation", tr("Tahlilda pastki tomon", "Bottom side in analysis"), [
              ["white", tr("Oqlar", "White")], ["black", tr("Qoralar", "Black")],
            ])}
            {toggle("coordinates", tr("Katak koordinatalari", "Square coordinates"))}
            {toggle("legalMoves", tr("Ruxsat etilgan yurishlarni ko‘rsatish", "Show legal moves"))}
            {toggle("animations", tr("Donalar animatsiyasi", "Piece animations"))}
          </section>

          <section className="settings-card">
            <h2><Cpu aria-hidden="true" />{tr("Tahlil va murabbiy", "Analysis and coach")}</h2>
            {toggle("engineEnabled", tr("Jonli Stockfish tahlili", "Live Stockfish analysis"))}
            {toggle("showArrows", tr("Tavsiya strelkalari", "Suggested-move arrows"))}
            {select("depth", tr("Hisoblash chuqurligi", "Analysis depth"), [
              [14, tr("Tez · 14", "Fast · 14")], [15, "15"], [18, tr("Muvozanatli · 18", "Balanced · 18")], [22, tr("Chuqur · 22", "Deep · 22")],
            ])}
            {select("multiPv", tr("Tavsiya variantlari soni", "Suggested lines"), [[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]])}
            {toggle("autoReview", tr("O‘yin tugashi bilan tahlil", "Review finished games automatically"))}
            {toggle("notifyTelegram", tr("Telegramda hisobot bildirishnomasi", "Telegram review notifications"))}
          </section>

          <section className="settings-card">
            <h2><Swords aria-hidden="true" />{tr("Yangi o‘yin", "New game")}</h2>
            {select("timeControl", tr("Standart vaqt nazorati", "Default time control"), [
              ["1+0", "1+0"], ["3+0", "3+0"], ["3+2", "3+2"], ["5+0", "5+0"], ["10+0", "10+0"], ["0+0", tr("Vaqtsiz", "Unlimited")],
            ])}
            {select("playSide", tr("Standart rang", "Default color"), [
              ["white", tr("Oqlar", "White")], ["random", tr("Tasodifiy", "Random")], ["black", tr("Qoralar", "Black")],
            ])}
            {toggle("sound", tr("Yurish tovushlari", "Move sounds"))}
            {toggle("haptics", tr("Telegramda yurish tebranishi", "Move vibration in Telegram"))}
          </section>

          <section className="settings-card">
            <h2><Globe aria-hidden="true" />{tr("Interfeys", "Interface")}</h2>
            {select("lang", tr("Til", "Language"), [["uz", "O‘zbekcha"], ["en", "English"]])}
            {toggle("sidebarCollapsed", tr("Yon menyuni ixcham ko‘rsatish", "Use a compact sidebar"))}
            <button type="button" className="analysis-button" onClick={onOpenOnboarding}>{tr("Tanishuvni ko‘rish", "View welcome guide")}</button>
            <button type="button" className="analysis-button" onClick={() => onChange(DEFAULT_PREFERENCES)}>{tr("Standart sozlamalarni tiklash", "Restore default preferences")}</button>
          </section>
        </div>
      </div>
    </main>
  );
}
