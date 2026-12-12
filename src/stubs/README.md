# Bouchons (stubs)

Implémentations **minimales** des contrats de `src/contracts/`, pour que le socle
tourne de bout en bout. Chaque lot remplace le sien dans `src/modules.ts`, puis
supprime le bouchon devenu inutile. Ne pas les enrichir ici.

| Bouchon | Contrat | Lot qui le remplace |
|---|---|---|
| `flatLake.ts` | `WorldQuery` | Univers |
| `basicWorldView.ts` | `WorldView` | Univers |
| `steadyWind.ts` | `WindModel` | Physique |
| `kinematicPhysics.ts` | `BoatPhysics` | Physique |
| `boxBoatView.ts` | `BoatView` | Voilier |
| `silentPedagogy.ts` | `Pedagogy` | Pédagogie/UI |
