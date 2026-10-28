import { useAuth } from "@/hooks/useAuth";
import { normalizeName } from "./forecast";

/** Admin enxerga a equipe toda; vendedor enxerga só os próprios números (pelo nome vinculado ao usuário). */
export function useSellerScope() {
  const { isAdmin, sellerAssignment, user } = useAuth();
  const myName = (sellerAssignment as any)?.seller_name as string | undefined;
  return {
    isAdmin,
    userId: user?.id,
    sellerName: myName,
    canSee: (name: string | null | undefined) => isAdmin || !myName || normalizeName(name) === normalizeName(myName),
  };
}
