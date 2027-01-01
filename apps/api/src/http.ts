import { BadRequestException, Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Response } from "express";
import { z } from "zod";

export function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues.map((i) => `${i.path.join(".") || "Request"}: ${i.message}`).join("; "));
  return r.data;
}

/** Runs something that can fail because of user input or an outside service, and shows the reason. */
export async function explain<T>(f: () => Promise<T> | T): Promise<T> {
  try { return await f(); } catch (e) { throw new BadRequestException((e as Error).message); }
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (e instanceof HttpException) return res.status(e.getStatus()).json({ error: e.message });
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2025") return res.status(404).json({ error: "Not found" });
      if (e.code === "P2002") return res.status(409).json({ error: "This already exists" });
    }
    console.error(e);
    return res.status(500).json({ error: "Something went wrong. See the API log." });
  }
}
