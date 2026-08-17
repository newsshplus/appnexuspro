import { useMemo } from "react";

interface ScoreGaugeProps {
  score: number;
  size?: number;
}

export default function ScoreGauge({ score, size = 180 }: ScoreGaugeProps) {
  const { color, percentage } = useMemo(() => {
    const pct = Math.min(Math.max(score / 1000, 0), 1);
    let c = "hsl(var(--destructive))";
    if (score > 850) c = "hsl(var(--accent))";
    else if (score > 600) c = "hsl(142, 71%, 45%)"; // Emerald
    else if (score > 300) c = "hsl(30, 90%, 50%)"; // Orange
    return { color: c, percentage: pct };
  }, [score]);

  const radius = (size - 20) / 2;
  const circumference = Math.PI * radius;
  const offset = circumference * (1 - percentage);

  return (
    <div className="flex flex-col items-center gap-2">
      <svg width={size} height={size / 2 + 10} viewBox={`0 0 ${size} ${size / 2 + 10}`}>
        <path
          d={`M 10,${size / 2} A ${radius},${radius} 0 0 1 ${size - 10},${size / 2}`}
          fill="none"
          stroke="hsl(var(--muted))"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d={`M 10,${size / 2} A ${radius},${radius} 0 0 1 ${size - 10},${size / 2}`}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.8s ease" }}
        />
        <text x={size / 2} y={size / 2 - 10} textAnchor="middle" className="fill-foreground text-2xl font-bold" fontSize="28">
          {score}
        </text>
        <text x={size / 2} y={size / 2 + 10} textAnchor="middle" className="fill-muted-foreground text-xs" fontSize="12">
          / 1000
        </text>
      </svg>
    </div>
  );
}
