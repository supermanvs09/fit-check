import { NextResponse } from "next/server";

/** The example has no server behind it. Its answers come from src/example, inside the browser. */
export const proxy = () => NextResponse.json({ success: false, error: "NO_SERVER", message: "This is the example. There is no server behind it." }, { status: 404 });
export const config = { matcher: "/api/:path*" };
