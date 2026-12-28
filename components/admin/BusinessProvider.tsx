"use client";

import { createContext, useContext } from "react";
import { setPrintBusiness, type Business } from "@/lib/business";

const Ctx = createContext<Business | null>(null);

/** Gives screens the business profile, and hands it to the print templates in this browser. */
export function BusinessProvider({ business, children }: { business: Business; children: React.ReactNode }) {
  setPrintBusiness(business);
  return <Ctx.Provider value={business}>{children}</Ctx.Provider>;
}

export function useBusiness(): Business {
  const b = useContext(Ctx);
  if (!b) throw new Error("useBusiness needs a BusinessProvider");
  return b;
}
