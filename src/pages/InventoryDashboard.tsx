import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Package, DollarSign, CheckCircle2, XCircle, ExternalLink } from "lucide-react";
import { useState, useMemo } from "react";
import AppSidebar from "@/components/AppSidebar";

async function fetchAll(table: string, columns: string) {
  const out: any[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase.from(table as any).select(columns).range(from, from + 999);
    if (error) throw error;
    if (!data || data.length === 0) break;
    out.push(...data);
    if (data.length < 1000) break;
    from += 1000;
  }
  return out;
}

type StatusFilter = "all" | "active" | "inactive";

export default function InventoryDashboard() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const { data: products, isLoading } = useQuery({
    queryKey: ['inventory-google-feed'],
    staleTime: 24 * 60 * 60 * 1000, // 24h
    gcTime: 48 * 60 * 60 * 1000,   // 48h
    queryFn: async () => {
      const rows = await fetchAll('google_feed_products', 'product_id,title,price,sale_price,availability,brand,product_type,image_link,link,gtin');
      return (rows as any[]).map((r) => {
        const active = r.availability === 'in_stock' || r.availability === 'in stock';
        return {
          sku: r.product_id,
          title: r.title || '—',
          brand: r.brand || '—',
          category: r.product_type || '—',
          price: Number(r.price || 0),
          salePrice: r.sale_price ? Number(r.sale_price) : null,
          availability: r.availability || '—',
          active,
          image: r.image_link || '',
          link: r.link || '',
          gtin: r.gtin || '',
        };
      });
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (products || []).filter((p) => {
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'inactive' && p.active) return false;
      if (!q) return true;
      return p.sku.toLowerCase().includes(q) ||
             p.title.toLowerCase().includes(q) ||
             p.brand.toLowerCase().includes(q) ||
             p.category.toLowerCase().includes(q);
    });
  }, [products, search, statusFilter]);

  const stats = useMemo(() => {
    const list = products || [];
    const active = list.filter((p) => p.active);
    const totalValue = active.reduce((a, p) => a + (p.salePrice ?? p.price), 0);
    return {
      total: list.length,
      active: active.length,
      inactive: list.length - active.length,
      totalValue,
    };
  }, [products]);

  return (
    <div className="flex min-h-screen w-full bg-background">
      <AppSidebar />
      <main className="flex-1 p-6 space-y-6 overflow-auto">
        <h1 className="text-3xl font-bold">Gestão de Estoque (Google Feed)</h1>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="cursor-pointer" onClick={() => setStatusFilter('all')}>
            <CardContent className="pt-6 flex items-center gap-3">
              <div className="p-2 bg-blue-100 rounded-full"><Package className="text-blue-600 w-5 h-5" /></div>
              <div><p className="text-xs text-muted-foreground">Total Produtos</p><p className="text-2xl font-bold">{stats.total.toLocaleString()}</p></div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer" onClick={() => setStatusFilter('active')}>
            <CardContent className="pt-6 flex items-center gap-3">
              <div className="p-2 bg-green-100 rounded-full"><CheckCircle2 className="text-green-600 w-5 h-5" /></div>
              <div><p className="text-xs text-muted-foreground">Ativos</p><p className="text-2xl font-bold text-green-600">{stats.active.toLocaleString()}</p></div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer" onClick={() => setStatusFilter('inactive')}>
            <CardContent className="pt-6 flex items-center gap-3">
              <div className="p-2 bg-orange-100 rounded-full"><XCircle className="text-orange-600 w-5 h-5" /></div>
              <div><p className="text-xs text-muted-foreground">Inativos</p><p className="text-2xl font-bold text-orange-600">{stats.inactive.toLocaleString()}</p></div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6 flex items-center gap-3">
              <div className="p-2 bg-purple-100 rounded-full"><DollarSign className="text-purple-600 w-5 h-5" /></div>
              <div><p className="text-xs text-muted-foreground">Valor Catálogo Ativo</p><p className="text-xl font-bold">R$ {stats.totalValue.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</p></div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Catálogo do Google Feed</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2 items-center">
              <Input
                placeholder="Buscar por SKU, nome, marca, categoria..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="max-w-md"
              />
              {(['all','active','inactive'] as StatusFilter[]).map(s => (
                <Button key={s} size="sm" variant={statusFilter === s ? 'default' : 'outline'} onClick={() => setStatusFilter(s)}>
                  {s === 'all' ? 'Todos' : s === 'active' ? 'Ativos' : 'Inativos'}
                </Button>
              ))}
              <span className="text-xs text-muted-foreground ml-auto">Exibindo {filtered.length.toLocaleString()} de {stats.total.toLocaleString()}</span>
            </div>
            <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-background">
                  <TableRow>
                    <TableHead className="w-14"></TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Produto</TableHead>
                    <TableHead>Marca</TableHead>
                    <TableHead>Categoria</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Preço</TableHead>
                    <TableHead className="text-right">Promo</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground py-8">Carregando feed...</TableCell></TableRow>}
                  {!isLoading && filtered.length === 0 && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground py-8">Nenhum produto encontrado.</TableCell></TableRow>}
                  {filtered.slice(0, 2000).map((p) => (
                    <TableRow key={p.sku}>
                      <TableCell>
                        {p.image ? (
                          <img src={p.image} alt={p.title} className="w-10 h-10 object-cover rounded" loading="lazy" />
                        ) : <div className="w-10 h-10 bg-muted rounded" />}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{p.sku}</TableCell>
                      <TableCell className="max-w-[260px] truncate" title={p.title}>{p.title}</TableCell>
                      <TableCell className="text-xs">{p.brand}</TableCell>
                      <TableCell className="text-xs max-w-[180px] truncate" title={p.category}>{p.category}</TableCell>
                      <TableCell>
                        <Badge variant={p.active ? 'default' : 'secondary'} className="text-[10px]">
                          {p.active ? 'Ativo' : 'Inativo'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">R$ {p.price.toFixed(2)}</TableCell>
                      <TableCell className="text-right text-green-600">{p.salePrice ? `R$ ${p.salePrice.toFixed(2)}` : '—'}</TableCell>
                      <TableCell>
                        {p.link && (
                          <a href={p.link} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1 text-xs">
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {filtered.length > 2000 && (
                <div className="text-xs text-muted-foreground text-center py-2">Exibindo primeiros 2.000 de {filtered.length.toLocaleString()}. Use a busca para refinar.</div>
              )}
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
