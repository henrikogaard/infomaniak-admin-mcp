import { InfomaniakAuthError } from "./errors.js";
import { loadConfig } from "../config.js";
import { childLogger } from "../runtime/logger.js";

const log = childLogger({ module: "infomaniak/manager-session" });

export interface ManagerSession {
  sasession: string;
  xsrfToken: string;
  source: "auto" | "manual";
  acquiredAt: Date;
}

export async function loadManagerSession(): Promise<ManagerSession> {
  const config = loadConfig();

  if (config.INFOMANIAK_AUTH_MODE === "disabled") {
    throw new InfomaniakAuthError({
      message: "Manager-private operations are disabled",
      actionable:
        "Session-cookie auth is opt-in. Set INFOMANIAK_AUTH_MODE=manual with INFOMANIAK_SASESSION and INFOMANIAK_XSRF_TOKEN, or INFOMANIAK_AUTH_MODE=auto to read a local browser profile. Session-cookie auth grants a full account session beyond the API token's scopes.",
    });
  }

  if (config.INFOMANIAK_AUTH_MODE === "manual") {
    if (!config.INFOMANIAK_SASESSION || !config.INFOMANIAK_XSRF_TOKEN) {
      throw new InfomaniakAuthError({
        message: "Manual auth selected but credentials are missing",
        actionable:
          "Set both INFOMANIAK_SASESSION and INFOMANIAK_XSRF_TOKEN in your environment, " +
          "or switch to INFOMANIAK_AUTH_MODE=auto to read a local browser profile. That grants a full account session beyond the API token's scopes.",
      });
    }
    return {
      sasession: config.INFOMANIAK_SASESSION,
      xsrfToken: decodeURIComponent(config.INFOMANIAK_XSRF_TOKEN),
      source: "manual",
      acquiredAt: new Date(),
    };
  }

  return loadSessionFromLocalProfile();
}

async function loadSessionFromLocalProfile(): Promise<ManagerSession> {
  const { default: chrome } = await import("chrome-cookies-secure").catch(() => {
    throw new InfomaniakAuthError({
      message: "The optional browser integration is unavailable",
      actionable: "Automatic browser authentication is not included in the default installation. Use API token access with INFOMANIAK_AUTH_MODE=disabled.",
    });
  });

  const profileOverride =
    process.env["CHROME_COOKIES_PATH"] || process.env["CHROME_PROFILE"];
  const cookieJar = await new Promise<Record<string, string>>(
    (resolve, reject) => {
      const cb = (err: Error | null, cookies: Record<string, string>): void => {
        if (err) {
          reject(err);
          return;
        }
        resolve(cookies);
      };
      if (profileOverride) {
        chrome.getCookies(
          "https://manager.infomaniak.com/",
          "object",
          cb,
          profileOverride,
        );
      } else {
        chrome.getCookies("https://manager.infomaniak.com/", "object", cb);
      }
    },
  ).catch((err: unknown) => {
    log.error({ err }, "Failed to read local browser profile cookies");
    throw new InfomaniakAuthError({
      message: "Could not read session cookies from the local browser profile",
      actionable:
        "Sign in to https://manager.infomaniak.com in a local browser profile, then retry. " +
        "Alternatively, switch to INFOMANIAK_AUTH_MODE=manual and set the manager cookies as environment variables.",
      cause: err,
    });
  });

  const sasession = cookieJar["SASESSION"];
  const xsrfRaw = cookieJar["MANAGER-XSRF-TOKEN"];

  if (!sasession || !xsrfRaw) {
    throw new InfomaniakAuthError({
      message: "Required session cookies were not found in the local browser profile",
      actionable:
        "Open https://manager.infomaniak.com in a local browser profile and sign in. Then retry. " +
        "If the problem persists, switch to INFOMANIAK_AUTH_MODE=manual.",
    });
  }

  log.debug(
    { source: "local-profile", hasSasession: true, hasXsrf: true },
    "Manager session loaded",
  );

  return {
    sasession,
    xsrfToken: decodeURIComponent(xsrfRaw),
    source: "auto",
    acquiredAt: new Date(),
  };
}
