/** Brand-asset upload form contract and state shape. */
export interface BrandAssetFormState {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Partial<Record<"name" | "file" | "placement", string>>;
}

export const emptyBrandAssetState: BrandAssetFormState = { status: "idle" };
