import { cn } from "@/lib/utils";

interface MiniChartProps {
  data: number[];
  height?: number;
  color?: string;
  className?: string;
}

export function MiniChart({
  data,
  height = 40,
  color = "hsl(var(--primary))",
  className
}: MiniChartProps) {
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;

  const points = data.map((value, index) => ({
    x: (index / (data.length - 1)) * 100,
    y: height - ((value - min) / range) * height,
  }));

  const pathD = points
    .map((point, index) => {
      if (index === 0) return `M ${point.x} ${point.y}`;
      return `L ${point.x} ${point.y}`;
    })
    .join(" ");

  const areaPathD = `${pathD} L 100 ${height} L 0 ${height} Z`;

  return (
    <div className={cn("relative", className)}>
      <svg
        viewBox={`0 0 100 ${height}`}
        className="w-full h-full"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={`gradient-${color.replace(/[^a-zA-Z0-9]/g, "")}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={color} stopOpacity="0.3" />
            <stop offset="100%" stopColor={color} stopOpacity="0.05" />
          </linearGradient>
        </defs>
        <path
          d={areaPathD}
          fill={`url(#gradient-${color.replace(/[^a-zA-Z0-9]/g, "")})`}
        />
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export default MiniChart;