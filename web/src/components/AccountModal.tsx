"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, LogOut, User, X } from "lucide-react";
import { AuthRequestError, type AuthUser } from "@/lib/libraryApi";
import type { Language } from "@/lib/types";

interface AccountModalProps {
  open: boolean;
  ready: boolean;
  lang: Language;
  user: AuthUser | null;
  onClose: () => void;
  onRegister: (username: string, password: string, displayName?: string) => Promise<unknown>;
  onLogin: (username: string, password: string) => Promise<unknown>;
  onLogout: () => Promise<void>;
}

function authError(error: unknown, lang: Language) {
  const uz = lang === "uz";
  if (error instanceof AuthRequestError) {
    switch (error.status) {
      case 400: return uz ? "Login va parol talablarini tekshiring." : "Check the username and password requirements.";
      case 401: return uz ? "Login yoki parol xato." : "Incorrect username or password.";
      case 403: return uz ? "Hisobga kirish cheklangan." : "Access to this account is restricted.";
      case 409: return uz ? "Bu login band. Boshqasini tanlang." : "That username is taken. Choose another.";
      case 429: return uz ? "Urinishlar ko‘payib ketdi. Birozdan keyin qayta urinib ko‘ring." : "Too many attempts. Try again shortly.";
    }
  }
  return uz ? "Amal bajarilmadi. Ulanishni tekshirib, qayta urinib ko‘ring." : "The request failed. Check your connection and try again.";
}

export function AccountModal({ open, ready, lang, user, onClose, onRegister, onLogin, onLogout }: AccountModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [register, setRegister] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const uz = lang === "uz";
  const signedIn = user && user.authProvider !== "guest";

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  if (!open) return null;

  function dismiss() {
    if (busy) return;
    setError("");
    setVisible(false);
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    const form = new FormData(event.currentTarget);
    const username = String(form.get("username") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const displayName = String(form.get("displayName") ?? "").trim();
    if (register && !/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
      setError(uz ? "Login 3–32 belgidan iborat bo‘lsin. Lotin harfi, raqam, nuqta, chiziqcha yoki pastki chiziq ishlating." : "Use 3–32 letters, digits, dots, hyphens, or underscores.");
      return;
    }
    if (register && (new TextEncoder().encode(password).length < 6 || new TextEncoder().encode(password).length > 128)) {
      setError(uz ? "Parol uzunligi ruxsat etilgan chegaradan tashqarida." : "The password is outside the supported length.");
      return;
    }
    if (register && password !== form.get("confirmPassword")) {
      setError(uz ? "Parollar bir xil emas." : "The passwords do not match.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      if (register) await onRegister(username, password, displayName || undefined);
      else await onLogin(username, password);
      dismiss();
    } catch (caught) {
      setError(authError(caught, lang));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await onLogout();
      dismiss();
    } catch (caught) {
      setError(authError(caught, lang));
    } finally {
      setBusy(false);
    }
  }

  const action = register ? (uz ? "Hisob ochish" : "Create account") : (uz ? "Kirish" : "Sign in");

  return (
    <dialog ref={dialog} className="account-dialog" aria-labelledby="account-title"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <div className="account-content">
        <header className="account-heading">
          <span className="play-icon"><User aria-hidden="true" /></span>
          <h2 id="account-title">{signedIn ? (uz ? "Shaxsiy hisob" : "Your account") : (uz ? "MiraChess hisobi" : "MiraChess account")}</h2>
          <button type="button" className="analysis-button" onClick={dismiss} disabled={busy}
            aria-label={uz ? "Hisob oynasini yopish" : "Close account window"}><X aria-hidden="true" /></button>
        </header>

        {signedIn ? (
          <>
            <div className="account-profile">
              <strong>{user.displayName}</strong>
              <span>{user.authProvider === "telegram" ? "Telegram" : `@${user.username}`}{typeof user.elo === "number" ? ` · ${user.elo} Elo` : ""}</span>
            </div>
            <button type="button" className="analysis-button" onClick={() => void signOut()} disabled={busy}>
              <LogOut aria-hidden="true" /> {uz ? "Hisobdan chiqish" : "Sign out"}
            </button>
          </>
        ) : (
          <>
            <div className="analysis-tabs" role="group" aria-label={uz ? "Hisob amali" : "Account action"}>
              <button type="button" aria-pressed={!register} disabled={busy} onClick={() => { setRegister(false); setError(""); setVisible(false); }}>{uz ? "Kirish" : "Sign in"}</button>
              <button type="button" aria-pressed={register} disabled={busy} onClick={() => { setRegister(true); setError(""); setVisible(false); }}>{uz ? "Ro‘yxatdan o‘tish" : "Sign up"}</button>
            </div>
            <form key={String(register)} className="account-form" onSubmit={(event) => void submit(event)}>
              {register && <label>{uz ? "Ko‘rinadigan ism (ixtiyoriy)" : "Display name (optional)"}
                <input className="play-input" name="displayName" autoComplete="nickname" maxLength={48} />
              </label>}
              <label>{uz ? "Login" : "Username"}
                <input className="play-input" name="username" autoComplete="username" autoCapitalize="none"
                  spellCheck={false} required minLength={register ? 3 : undefined} maxLength={register ? 32 : 128} />
              </label>
              <label htmlFor="account-password">{uz ? "Parol" : "Password"}</label>
              <div className="account-password">
                <input id="account-password" className="play-input" name="password" type={visible ? "text" : "password"}
                  autoComplete={register ? "new-password" : "current-password"} required minLength={register ? 6 : undefined}
                  maxLength={128} aria-describedby={register ? "account-password-hint" : undefined} />
                <button type="button" className="analysis-button" onClick={() => setVisible(!visible)}
                  aria-label={visible ? (uz ? "Parolni yashirish" : "Hide password") : (uz ? "Parolni ko‘rsatish" : "Show password")}>
                  {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
              </div>
              {register && <>
                <small id="account-password-hint">{uz ? "Kamida 6 belgi." : "At least 6 characters."}</small>
                <label>{uz ? "Parolni takrorlang" : "Confirm password"}
                  <input className="play-input" name="confirmPassword" type={visible ? "text" : "password"}
                    required autoComplete="new-password" maxLength={128} />
                </label>
              </>}
              {error && <p className="play-error" role="alert">{error}</p>}
              <button type="submit" className="play-action" disabled={busy || !ready}>
                {busy || !ready ? (uz ? "Kuting…" : "Please wait…") : action}
              </button>
            </form>
          </>
        )}
        {signedIn && error && <p className="play-error" role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
