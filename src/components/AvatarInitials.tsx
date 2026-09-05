import { cn } from "@/lib/utils";

interface AvatarInitialsProps {
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const sizeClasses = {
  sm: "w-8 h-8 text-xs",
  md: "w-10 h-10 text-sm",
  lg: "w-12 h-12 text-base",
};

const colorPalette = [
  "bg-primary/20 text-primary",
  "bg-chart-up/20 text-chart-up",
  "bg-chart-down/20 text-chart-down",
  "bg-yellow-500/20 text-yellow-600 dark:text-yellow-400",
  "bg-purple-500/20 text-purple-600 dark:text-purple-400",
  "bg-blue-500/20 text-blue-600 dark:text-blue-400",
  "bg-pink-500/20 text-pink-600 dark:text-pink-400",
  "bg-cyan-500/20 text-cyan-600 dark:text-cyan-400",
];

function getInitials(name: string) {
  return name
    .split(" ")
    .map(word => word[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function getColorClass(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colorPalette[Math.abs(hash) % colorPalette.length];
}

export function AvatarInitials({
  name,
  size = "md",
  className
}: AvatarInitialsProps) {
  const initials = getInitials(name);
  const colorClass = getColorClass(name);

  return (
    <div
      className={cn(
        "rounded-full flex items-center justify-center font-semibold transition-all duration-200 hover:scale-105",
        sizeClasses[size],
        colorClass,
        className
      )}
      title={name}
    >
      {initials}
    </div>
  );
}

export default AvatarInitials;