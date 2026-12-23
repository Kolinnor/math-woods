import type { Dictionary } from "@/lib/i18n/types";
import { configureKofi } from "./actions";

type Props = {
  copy: Dictionary["support"];
  connection: { live: boolean; testedAt: Date | null } | null;
  invalid: boolean;
};

export function Connection({ copy, connection, invalid }: Props) {
  const url = new URL("/api/kofi", process.env.APP_URL?.trim() || "https://mathwoods.org");
  return (
    <details className="panel mt-8 max-w-3xl p-4" id="kofi" open={!connection?.live || invalid}>
      <summary className="cursor-pointer font-semibold">{copy.owner}</summary>
      <div className="mt-4 grid gap-3 text-sm leading-relaxed">
        <a className="underline" href="https://ko-fi.com/manage/webhooks" target="_blank" rel="noopener noreferrer">
          {copy.settings}
        </a>
        {!connection?.live && <p>{copy.setup}</p>}
        <code className="break-all">{url.href}</code>
        {!connection ? (
          <form action={configureKofi} className="grid gap-3">
            <label>
              {copy.token}
              <input name="token" type="password" autoComplete="off" minLength={16} maxLength={256} required />
            </label>
            {invalid && <p role="alert">{copy.invalid}</p>}
            <button type="submit" className="button w-fit" name="connection" value="configure">{copy.save}</button>
          </form>
        ) : (
          <form action={configureKofi} className="flex flex-wrap gap-3">
            <p className="w-full">{connection.live ? copy.live : connection.testedAt ? copy.tested : copy.testing}</p>
            {!connection.live && connection.testedAt && (
              <button type="submit" name="connection" value="activate" className="button">{copy.activate}</button>
            )}
            <button type="submit" name="connection" value="disconnect" className="button secondary">{copy.disconnect}</button>
          </form>
        )}
      </div>
    </details>
  );
}
