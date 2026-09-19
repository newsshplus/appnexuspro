import React, { createContext, useContext, useState, useEffect } from "react";
import type { Client, Campaign } from "@/types";
import { getJsonCache, setJsonCache } from "@/lib/persistent-cache";

interface DataContextType {
  clients: Client[];
  setClients: (clients: Client[]) => void;
  campaigns: Campaign[];
  setCampaigns: (campaigns: Campaign[] | ((prev: Campaign[]) => Campaign[])) => void;
}

const CLIENTS_CACHE_KEY = "global_clients_v1";
const CAMPAIGNS_CACHE_KEY = "global_campaigns_v1";

const DataContext = createContext<DataContextType>({
  clients: [],
  setClients: () => {},
  campaigns: [],
  setCampaigns: () => {},
});

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [clients, setClientsState] = useState<Client[]>([]);
  const [campaigns, setCampaignsState] = useState<Campaign[]>([]);
  const [loaded, setLoaded] = useState(false);

  // Load from persistent cache on mount
  useEffect(() => {
    const init = async () => {
      try {
        const [c, cp] = await Promise.all([
          getJsonCache<Client[]>(CLIENTS_CACHE_KEY),
          getJsonCache<Campaign[]>(CAMPAIGNS_CACHE_KEY),
        ]);
        if (c) setClientsState(c);
        if (cp) setCampaignsState(cp);
      } catch (e) {
        console.error("[DataContext] init error", e);
      } finally {
        setLoaded(true);
      }
    };
    init();
  }, []);

  const setClients = (c: Client[]) => {
    setClientsState(c);
    setJsonCache(CLIENTS_CACHE_KEY, c);
  };

  const setCampaigns = (cp: Campaign[] | ((prev: Campaign[]) => Campaign[])) => {
    setCampaignsState((prev) => {
      const next = typeof cp === "function" ? cp(prev) : cp;
      setJsonCache(CAMPAIGNS_CACHE_KEY, next);
      return next;
    });
  };

  return (
    <DataContext.Provider value={{ clients, setClients, campaigns, setCampaigns }}>
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => useContext(DataContext);
