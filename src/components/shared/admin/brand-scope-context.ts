import { createContext, useContext, useEffect } from "react";

export const BrandScopeContext = createContext<((brandId: string | null) => void) | null>(null);

export const useRecordBrand = (brandId: string | null | undefined): void => {
  const setBrand = useContext(BrandScopeContext);
  useEffect(() => {
    if (!brandId) return undefined;
    setBrand?.(brandId);
    return () => setBrand?.(null);
  }, [setBrand, brandId]);
};
