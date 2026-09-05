import { useState, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface AnimatedStatProps {
  value: number;
  duration?: number;
  format?: "currency" | "number" | "percentage";
  prefix?: string;
  suffix?: string;
  className?: string;
}

export function AnimatedStat({
  value,
  duration = 1000,
  format = "number",
  prefix = "",
  suffix = "",
  className
}: AnimatedStatProps) {
  const [displayValue, setDisplayValue] = useState(0);
  const startValue = useRef(0);
  const startTime = useRef(0);
  const animationFrame = useRef<number>();

  useEffect(() => {
    startValue.current = displayValue;
    startTime.current = performance.now();

    const animate = (currentTime: number) => {
      const elapsed = currentTime - startTime.current;
      const progress = Math.min(elapsed / duration, 1);

      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startValue.current + (value - startValue.current) * eased;

      setDisplayValue(current);

      if (progress < 1) {
        animationFrame.current = requestAnimationFrame(animate);
      }
    };

    animationFrame.current = requestAnimationFrame(animate);

    return () => {
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current);
      }
    };
  }, [value, duration]);

  const formatValue = (val: number) => {
    switch (format) {
      case "currency":
        return `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      case "percentage":
        return `${val.toFixed(1)}%`;
      case "number":
      default:
        return Math.round(val).toLocaleString("pt-BR");
    }
  };

  return (
    <span className={cn("font-mono font-bold transition-all duration-200", className)}>
      {prefix}{formatValue(displayValue)}{suffix}
    </span>
  );
}

export default AnimatedStat;