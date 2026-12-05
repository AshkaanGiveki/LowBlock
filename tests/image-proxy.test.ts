import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GET as getPlayerImage } from "@/app/api/player-image/[playerId]/route";
import { GET as getTeamImage } from "@/app/api/team-image/[teamId]/route";

describe("player and team image proxy routes", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe("GET /api/player-image/[playerId]", () => {
    it("returns 404 for invalid or non-numeric player ID", async () => {
      const res1 = await getPlayerImage(new Request("http://localhost/api/player-image/invalid"), {
        params: Promise.resolve({ playerId: "invalid" }),
      });
      expect(res1.status).toBe(404);

      const res2 = await getPlayerImage(new Request("http://localhost/api/player-image/0"), {
        params: Promise.resolve({ playerId: "0" }),
      });
      expect(res2.status).toBe(404);
    });

    it("serves cached WebP locally, supports conditional requests and never accesses upstream",async()=>{
      const dir=await mkdtemp(path.join(os.tmpdir(),"lowblock-portraits-"));
      const previous=process.env.LOWBLOCK_PLAYER_PORTRAIT_DIR;
      process.env.LOWBLOCK_PLAYER_PORTRAIT_DIR=dir;
      global.fetch=vi.fn().mockRejectedValue(new Error("Network must not be used"));
      try{
        // A valid small WebP raster, not a claimed MIME type or arbitrary HTML.
        const bytes=Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA","base64");
        await writeFile(path.join(dir,"331209.webp"),bytes);
        const params=Promise.resolve({playerId:"331209"});
        const req=new Request("http://localhost/api/player-image/331209");
        const res=await getPlayerImage(req,{params});
        expect(res.status).toBe(200);
        expect(res.headers.get("Content-Type")).toBe("image/webp");
        expect(res.headers.get("Cache-Control")).toContain("max-age=86400");
        expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes);
        const cached=await getPlayerImage(new Request(req.url,{headers:{"If-None-Match":res.headers.get("ETag")!}}),{params});
        expect(cached.status).toBe(304);
        await writeFile(path.join(dir,"999998.webp"),"<html>Denied</html>");
        expect((await getPlayerImage(req,{params:Promise.resolve({playerId:"999998"})})).status).toBe(404);
        const missing=await getPlayerImage(req,{params:Promise.resolve({playerId:"999999"})});
        expect(missing.status).toBe(404);
        expect(missing.headers.get("Cache-Control")).toBe("no-store");
        // A later scheduled import can satisfy a former cache miss without any provider request.
        await writeFile(path.join(dir,"999999.webp"),bytes);
        const recovered=await getPlayerImage(new Request("http://localhost/api/player-image/999999?retry=1"),{params:Promise.resolve({playerId:"999999"})});
        expect(recovered.status).toBe(200);
        expect(Buffer.from(await recovered.arrayBuffer())).toEqual(bytes);
        expect(global.fetch).not.toHaveBeenCalled();
      }finally{
        if(previous===undefined)delete process.env.LOWBLOCK_PLAYER_PORTRAIT_DIR;
        else process.env.LOWBLOCK_PLAYER_PORTRAIT_DIR=previous;
        await rm(dir,{recursive:true,force:true});
      }
    });

  });

  describe("GET /api/team-image/[teamId]", () => {
    it("returns 404 for invalid team ID", async () => {
      const res = await getTeamImage(new Request("http://localhost/api/team-image/xyz"), {
        params: Promise.resolve({ teamId: "xyz" }),
      });
      expect(res.status).toBe(404);
    });

    it("falls back to Sofascore when SportsAPI key is absent and serves image", async () => {
      const mockImageBuffer = new Uint8Array([137, 80, 78, 71]).buffer;
      global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes("img.sofascore.com/api/v1/team/2817/image")) {
          const headers = (init?.headers as Record<string, string>) || {};
          expect(headers["Referer"]).toBe("https://www.sofascore.com/");
          return Promise.resolve(
            new Response(mockImageBuffer, {
              status: 200,
              headers: { "Content-Type": "image/png" },
            }),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      });

      const res = await getTeamImage(new Request("http://localhost/api/team-image/2817"), {
        params: Promise.resolve({ teamId: "2817" }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("image/png");
      // Team images are intentionally refreshed within a day, unlike player photos.
      expect(res.headers.get("Cache-Control")).toContain("public, max-age=86400");
    });
  });
});
