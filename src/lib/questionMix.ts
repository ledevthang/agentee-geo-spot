export function questionMix(total: number) {
  const weights = {
    brand: 0.1,
    comparison: 0.2,
    category: 0.3,
    buying_advice: 0.24,
    problem_solving: 0.16,
  };

  const counts = {
    brand: Math.max(1, Math.round(total * weights.brand)),
    comparison: Math.max(1, Math.round(total * weights.comparison)),
    category: Math.max(1, Math.round(total * weights.category)),
    buying_advice: Math.max(1, Math.round(total * weights.buying_advice)),
    problem_solving: 0,
  };
  counts.problem_solving = Math.max(
    1,
    total - counts.brand - counts.comparison - counts.category - counts.buying_advice,
  );

  return counts;
}
