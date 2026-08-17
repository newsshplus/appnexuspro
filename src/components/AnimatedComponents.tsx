import { motion } from "framer-motion";
import { ReactNode } from "react";

interface AnimatedCardProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  hover?: boolean;
  onClick?: () => void;
}

export const AnimatedCard = ({ children, className = "", delay = 0, hover = true, onClick }: AnimatedCardProps) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.4, delay, ease: "easeOut" }}
    whileHover={hover ? { y: -2, transition: { duration: 0.15 } } : undefined}
    className={className}
    onClick={onClick}
  >
    {children}
  </motion.div>
);

export const AnimatedPage = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    transition={{ duration: 0.3 }}
    className={className}
  >
    {children}
  </motion.div>
);

export const PulsingDot = ({ color = "bg-chart-up" }: { color?: string }) => (
  <span className="relative flex h-3 w-3">
    <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${color} opacity-75`} />
    <span className={`relative inline-flex rounded-full h-3 w-3 ${color}`} />
  </span>
);

export const StatusBadge = ({ status }: { status: "green" | "yellow" | "red" }) => {
  const config = {
    green: { color: "bg-chart-up", border: "border-chart-up/30", text: "text-chart-up", label: "Canal Verde" },
    yellow: { color: "bg-yellow-400", border: "border-yellow-400/30", text: "text-yellow-400", label: "Canal Amarelo" },
    red: { color: "bg-chart-down", border: "border-chart-down/30", text: "text-chart-down", label: "Canal Vermelho" },
  };
  const c = config[status];
  return (
    <span className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border ${c.border} ${c.text} text-xs font-sans font-semibold tracking-wide shadow-sm`}>
      <PulsingDot color={c.color} />
      {c.label}
    </span>
  );
};
