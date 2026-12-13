  }));
}
export function hasConflictingProductSpecs(left: Set<string>, right: Set<string>): boolean {
  if (!left.size || !right.size) return false;
  const dimensions = [
    { name: "voltage", units: ["v"] },
    { name: "power", units: ["w"] },
    { name: "mass-kg", units: ["kg"] },
    { name: "mass-g", units: ["g"] },
    { name: "length-mm", units: ["mm"] },
    { name: "length-cm", units: ["cm"] },
    { name: "length-m", units: ["m"] },
    { name: "pressure", units: ["psi"] },
    { name: "speed", units: ["rpm"] },
    { name: "length-inch", units: ["pol", "inch"] },
    { name: "volume", units: ["l"] },
    { name: "count", units: ["pcs"] },
  ];
  // Extrai primeiro os sufixos mais longos para não classificar "mm" como "m"
  // nem "kg" como "g". As unidades de naturezas distintas nunca se cruzam.
  const getUnit = (value: string) => value.match(/(rpm|psi|inch|pol|pcs|kg|mm|cm|unidades?|unid|pecas?|litros?|v|w|g|m|l)$/)?.[1];
  const canonicalUnit = (unit: string | undefined) => {
    if (!unit) return undefined;
    if (/^(unidades?|unid|pecas?)$/.test(unit)) return "pcs";
    if (/^litros?$/.test(unit)) return "l";
    return unit;
  };
  const getKind = (value: string) => {
    const unit = canonicalUnit(getUnit(value));
    return dimensions.find(d => d.units.includes(unit || ""))?.name;
  };
  const leftKinds = [...left].map(getKind).filter(Boolean);
  const rightKinds = [...right].map(getKind).filter(Boolean);
  // Se ambos os nomes declaram especificações, unidades de naturezas distintas
  // (por exemplo, 96 peças e 96 litros) não podem ser tratadas como equivalentes.
  if (leftKinds.length && rightKinds.length && !leftKinds.some(kind => rightKinds.includes(kind))) return true;
  for (const dimension of dimensions) {
    const a = [...left].filter(value => getKind(value) === dimension.name);
    const b = [...right].filter(value => getKind(value) === dimension.name);
    if (a.length && b.length && !a.some(value => b.includes(value))) return true;
  }
  return false;
}
