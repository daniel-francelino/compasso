import { createContext, useContext } from "react";

export type Crumb = { label: string; to?: string };

export const BreadcrumbItemsContext = createContext<Crumb[]>([]);
export const SetBreadcrumbsContext = createContext<((items: Crumb[]) => void) | null>(null);

export const useBreadcrumbItems = (): Crumb[] => useContext(BreadcrumbItemsContext);
