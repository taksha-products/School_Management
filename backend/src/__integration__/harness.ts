/**
 * Shared pieces for the integration tests: environment, a minimal app wrapper, an HTTP
 * client with its own cookie jar, and an in-memory MongoDB. Import this before anything
 * that reads the JWT secrets.
 */
process.env.JWT_SECRET = "integration-access-secret";
process.env.JWT_REFRESH_SECRET = "integration-refresh-secret";
process.env.COOKIE_SECURE = "false";
process.env.EMAIL_PROVIDER = "memory";
process.env.FRONTEND_URL = "https://school.test";

import type { AddressInfo } from "node:net";

import cookieParser from "cookie-parser";
import express from "express";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

let baseUrl = "";
let ipCounter = 0;

/** An express app with the given routers mounted and the server's duplicate-key handling. */
export const buildApp = (mount: (app: express.Express) => void): express.Express => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use(cookieParser());
  mount(app);
  // Mirrors the duplicate-key branch of the server's error handler.
  app.use(
    (err: Error & { code?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err.code === 11000) {
        res.status(400).json({ success: false, message: "already exists" });
        return;
      }
      res.status(500).json({ success: false, message: err.message });
    }
  );
  return app;
};

/** A cookie jar for one browser. Each client gets its own IP so rate limits don't collide. */
export class Client {
  private cookies = new Map<string, string>();
  private readonly ip = `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

  /** A client already signed in with the given access token. */
  static withAccessToken(token: string): Client {
    const client = new Client();
    client.cookies.set("access_token", token);
    return client;
  }

  async request(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { "x-forwarded-for": this.ip };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const index = pair!.indexOf("=");
      const name = pair!.slice(0, index);
      const value = pair!.slice(index + 1);
      if (!value || /Expires=Thu, 01 Jan 1970/i.test(line) || /Max-Age=0/i.test(line)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("json")) {
      const bytes = Buffer.from(await response.arrayBuffer());
      return { status: response.status, body: {} as Record<string, any>, contentType, bytes };
    }
    const text = await response.text();
    let json: Record<string, any> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    return { status: response.status, body: json, contentType, bytes: null as Buffer | null };
  }

  /** Sends a multipart form: text fields plus one file under "file". */
  async upload(path: string, fields: Record<string, string>, file?: { name: string; type: string; bytes: Buffer }) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    if (file) form.append("file", new Blob([new Uint8Array(file.bytes)], { type: file.type }), file.name);
    const headers: Record<string, string> = { "x-forwarded-for": this.ip };
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers, body: form });
    const text = await response.text();
    let json: Record<string, any> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    return { status: response.status, body: json };
  }

  get = (path: string) => this.request("GET", path);
  post = (path: string, body: unknown = {}) => this.request("POST", path, body);
  put = (path: string, body: unknown = {}) => this.request("PUT", path, body);
  delete = (path: string) => this.request("DELETE", path);

  /** Copy of the cookies, to replay an old session later. */
  snapshot(): Client {
    const copy = new Client();
    copy.cookies = new Map(this.cookies);
    (copy as unknown as { ip: string }).ip = this.ip;
    return copy;
  }
}

export const login = async (email: string, password: string) => {
  const client = new Client();
  const res = await client.post("/api/auth/login", { email, password });
  return { client, res };
};

/** Starts an in-memory MongoDB and the app; returns a function that stops both. */
export const startTestServer = async (
  app: express.Express,
  models: Array<{ syncIndexes: () => Promise<unknown> }>
): Promise<() => Promise<void>> => {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all(models.map((m) => m.syncIndexes()));
  const server = app.listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return async () => {
    server.close();
    await mongoose.disconnect();
    await mongo.stop();
  };
};
