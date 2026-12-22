"use client";

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import type { AcademicYear } from "@/lib/constants";

interface AdminYearContextValue {
    years: AcademicYear[];
    selectedYear: AcademicYear | null;
    setSelectedSlug: (slug: string | null) => void;
    refreshYears: () => Promise<void>;
}

const AdminYearContext = createContext<AdminYearContextValue>({
    years: [],
    selectedYear: null,
    setSelectedSlug: () => {},
    refreshYears: async () => {},
});

const YEAR_STORAGE_KEY = "admin-selected-year";

// null on failure, so a failed refresh keeps the years already loaded.
async function fetchYears(): Promise<AcademicYear[] | null> {
    const res = await fetch("/api/academic-years?include_test=1");
    return res.ok ? res.json() : null;
}

export function useAdminYear() {
    return useContext(AdminYearContext);
}

export function AdminYearProvider({ children }: { children: ReactNode }) {
    const [years, setYears] = useState<AcademicYear[]>([]);
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const yearSlug = searchParams.get("year");

    const refreshYears = useCallback(async () => {
        const data = await fetchYears();
        if (data) setYears(data);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchYears().then((data) => {
            if (data && !cancelled) setYears(data);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    // Once years are loaded, fill in a missing ?year param: the year last
    // picked in this tab if there is one (so any link that drops the param
    // keeps the admin on their chosen year), else the active year.
    useEffect(() => {
        if (years.length > 0 && !yearSlug) {
            const remembered = sessionStorage.getItem(YEAR_STORAGE_KEY);
            const fallback = years.find((y) => y.slug === remembered) ?? years.find((y) => y.is_active);
            if (fallback) {
                const params = new URLSearchParams(searchParams.toString());
                params.set("year", fallback.slug);
                router.replace(`${pathname}?${params.toString()}`);
            }
        }
    }, [years, yearSlug, pathname, searchParams, router]);

    useEffect(() => {
        if (yearSlug) sessionStorage.setItem(YEAR_STORAGE_KEY, yearSlug);
    }, [yearSlug]);

    const selectedYear = years.find((y) => y.slug === yearSlug) ?? years.find((y) => y.is_active) ?? null;

    const setSelectedSlug = (slug: string | null) => {
        if (!slug) return;
        const params = new URLSearchParams(searchParams.toString());
        params.set("year", slug);
        router.push(`${pathname}?${params.toString()}`);
    };

    return (
        <AdminYearContext.Provider value={{ years, selectedYear, setSelectedSlug, refreshYears }}>
            {children}
        </AdminYearContext.Provider>
    );
}
