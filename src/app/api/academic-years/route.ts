import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase";

// Test years are left out unless ?include_test=1 (the admin year picker).
export async function GET(request: NextRequest) {
    const includeTest = request.nextUrl.searchParams.get("include_test") === "1";
    const supabase = getAdminClient();
    const { data, error } = await supabase
        .from("academic_years")
        .select("*")
        .order("slug", { ascending: false });

    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(includeTest ? data : (data || []).filter((y) => !y.is_test));
}
