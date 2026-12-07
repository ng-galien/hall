import { describe, expect, it } from "vitest";
import { hasPreparationMarkers } from "../src/pages/council-decisions/CouncilDecisionDetailPage.tsx";

describe("council decision draft preparation markers", () => {
  it("flags task checkboxes and proposal phrasing still left in a draft", () => {
    expect(hasPreparationMarkers("- [ ] Vérifier le montant\n\nLe conseil décide...")).toBe(true);
    expect(hasPreparationMarkers("* [x] Fait")).toBe(true);
    expect(hasPreparationMarkers("Il est proposé au conseil municipal de décider le tarif.")).toBe(true);
    expect(
      hasPreparationMarkers("Le conseil municipal, après en avoir délibéré, décide :\n\n- Tarif fixé à 65 €."),
    ).toBe(false);
  });
});
