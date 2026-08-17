import React, { createContext, useContext, useState } from "react";
import type { Client, Campaign } from "@/types";

interface DataContextType {
  clients: Client[];
  setClients: React.Dispatch<React.SetStateAction<Client[]>>;
  campaigns: Campaign[];
  setCampaigns: React.Dispatch<React.SetStateAction<Campaign[]>>;
}

const DataContext = createContext<DataContextType>({
  clients: [],
  setClients: () => {},
  campaigns: [],
  setCampaigns: () => {},
});

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [clients, setClients] = useState<Client[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  return (
    <DataContext.Provider value={{ clients, setClients, campaigns, setCampaigns }}>
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => useContext(DataContext);
