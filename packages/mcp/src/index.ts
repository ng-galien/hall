#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { cloudflareAccessFromEnv, stdioMaxBufferBytes } from "./client.js";
import { DemonstrationWorkspaceClient } from "./demonstration.js";
import { createWorkspaceMcp, WorkspaceClient } from "./server.js";
import {
  hallOrigin,
  isOAuthSession,
  loadSession,
  loginOAuthSession,
  loginSession,
  logoutSession,
  refreshOAuthSession,
  sessionStatus,
} from "./session.js";

async function privatePassword(): Promise<string> {
  process.stdout.write("Password (hidden): ");
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error?: Error) => {
      process.stdin.off("data", read);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
      value = "";
    };
    const read = (chunk: string) => {
      for (const character of chunk) {
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u0003" || character === "\u0004") {
          finish(new Error("Hall login cancelled."));
          return;
        }
        if (character === "\u007f" || character === "\b") value = value.slice(0, -1);
        else if (character >= " ") value += character;
      }
    };
    process.stdin.on("data", read);
    process.stdin.resume();
  });
}

// @implements-requirement HALL-FR-WSP-470
async function main() {
  const args = process.argv.slice(2);
  const origin = hallOrigin(process.env.HALL_URL ?? "http://127.0.0.1:3100");
  const createStdioTransport = () => {
    const transport = new StdioServerTransport(process.stdin, process.stdout, {
      maxBufferSize: stdioMaxBufferBytes,
    });
    transport.onerror = (error) => {
      console.error(error instanceof Error ? error.message : String(error));
    };
    return transport;
  };
  if (args.length === 1 && args[0] === "--demonstration") {
    await createWorkspaceMcp(new DemonstrationWorkspaceClient({ allowLocalFiles: true }), {
      allowLocalFiles: true,
    }).connect(createStdioTransport());
    return;
  }
  if (!args.length) {
    const cloudflareAccess = cloudflareAccessFromEnv();
    const envAccessToken = process.env.HALL_ACCESS_TOKEN?.trim();
    const envSessionToken = process.env.HALL_SESSION_TOKEN?.trim();
    const saved = envAccessToken || envSessionToken ? undefined : await loadSession(origin);
    const client = envAccessToken
      ? new WorkspaceClient(origin, undefined, {
          allowLocalFiles: true,
          accessToken: envAccessToken,
          cloudflareAccess,
        })
      : saved && isOAuthSession(saved)
        ? new WorkspaceClient(origin, undefined, {
            allowLocalFiles: true,
            accessToken: saved.accessToken,
            refreshAccessToken: () => refreshOAuthSession(origin, cloudflareAccess),
            cloudflareAccess,
          })
        : new WorkspaceClient(origin, envSessionToken ?? (saved && !isOAuthSession(saved) ? saved.token : undefined), {
            allowLocalFiles: true,
            cloudflareAccess,
          });
    await createWorkspaceMcp(client, {
      allowLocalFiles: true,
    }).connect(createStdioTransport());
    return;
  }
  const [command, ...rest] = args;
  if (command === "--help") {
    console.log(
      "Hall MCP stdio server. Session commands: hall-workspace-mcp login [--oauth] [--url <origin>], status [--url <origin>], logout [--url <origin>]. --oauth connects via OAuth 2.1 + PKCE with automatic token refresh (no 12h re-login). Optional Cloudflare Access service tokens: HALL_CF_ACCESS_CLIENT_ID and HALL_CF_ACCESS_CLIENT_SECRET. Configure HALL_URL in the MCP client. Session storage currently supports POSIX; Windows login is unavailable. hall-workspace-mcp --demonstration follows the Hall demonstration desktop application running on this computer, without login, token or port.",
    );
    return;
  }
  let oauth = false;
  let url: string | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === "--oauth" && command === "login") {
      oauth = true;
    } else if (token === "--url" && index + 1 < rest.length && url === undefined) {
      url = rest[index + 1];
      index += 1;
    } else {
      throw new Error(
        "Use hall-workspace-mcp login [--oauth] [--url <origin>], status|logout [--url <origin>], --demonstration, or --help.",
      );
    }
  }
  if (!["login", "status", "logout"].includes(command))
    throw new Error(
      "Use hall-workspace-mcp login [--oauth] [--url <origin>], status|logout [--url <origin>], --demonstration, or --help.",
    );
  const selectedOrigin = url ? hallOrigin(url) : origin;
  if (command === "login") {
    if (process.platform === "win32")
      throw new Error("Private MCP session storage is not implemented on Windows. No session was stored.");
    if (oauth) {
      const identity = await loginOAuthSession(selectedOrigin);
      console.log(JSON.stringify(identity));
      return;
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY)
      throw new Error(
        "Hall login requires a private interactive terminal; passwords are never accepted as command arguments or MCP prompts.",
      );
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const email = (await prompt.question("Email: ")).trim();
    prompt.close();
    const identity = await loginSession(selectedOrigin, email, await privatePassword());
    console.log(JSON.stringify(identity));
  } else if (command === "status") console.log(JSON.stringify(await sessionStatus(selectedOrigin)));
  else console.log(JSON.stringify(await logoutSession(selectedOrigin)));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Hall MCP failed.");
  process.exitCode = 1;
});
