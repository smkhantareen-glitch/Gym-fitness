import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Minus,
  Package,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { SectionBadge } from '@/components/StatusBadge';
import { ThermalReceiptModal } from '@/components/ThermalReceiptModal';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  formatCurrency,
  formatDateShort,
  formatTimeShort,
  normalizeCurrencySymbol,
  parseCleanNumberInput,
} from '@/lib/dateUtils';
import {
  fetchPosSales,
  fetchProducts,
  recordPosSale,
  saveProduct,
} from '@/services/dataService';
import type {
  PaymentMethod,
  PosSale,
  PosSaleItem,
  ReceiptData,
  Section,
  SupplementProduct,
} from '@/types/database';

export const PosSupplementsScreen: React.FC = () => {
  const { activeSection, isOwner, profile, writableSection } = useAuth();
  const { branding } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const [products, setProducts] = useState<SupplementProduct[]>([]);
  const [sales, setSales] = useState<PosSale[]>([]);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<PosSaleItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [error, setError] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  // Add/Restock product panel
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [prodSku, setProdSku] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodCat, setProdCat] = useState('Protein');
  const [prodSection, setProdSection] = useState<Section>(writableSection);
  const [prodPrice, setProdPrice] = useState(4500);
  const [prodCost, setProdCost] = useState(3200);
  const [prodStock, setProdStock] = useState(10);

  const loadData = async () => {
    setLoading(true);
    try {
      const [prods, recentSales] = await Promise.all([
        fetchProducts(activeSection),
        fetchPosSales(activeSection, 50),
      ]);
      setProducts(prods);
      setSales(recentSales);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    setProdSection(writableSection);
  }, [activeSection, writableSection]);

  const addToCart = (prod: SupplementProduct) => {
    setError(null);
    if (prod.stock_qty <= 0) {
      setError(`${prod.name} is out of stock.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.product_id === prod.id);
      if (existing) {
        if (existing.qty + 1 > prod.stock_qty) {
          setError(`Only ${prod.stock_qty} units of ${prod.name} available.`);
          return prev;
        }
        return prev.map((i) =>
          i.product_id === prod.id
            ? { ...i, qty: i.qty + 1, line_total: (i.qty + 1) * i.unit_price }
            : i
        );
      }
      return [
        ...prev,
        {
          product_id: prod.id,
          sku: prod.sku,
          name: prod.name,
          qty: 1,
          unit_price: prod.price,
          line_total: prod.price,
        },
      ];
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((it) => {
          if (it.product_id !== productId) return it;
          const nextQty = it.qty + delta;
          if (nextQty <= 0) return null;
          if (prod && nextQty > prod.stock_qty) return it;
          return { ...it, qty: nextQty, line_total: nextQty * it.unit_price };
        })
        .filter((x): x is PosSaleItem => x !== null)
    );
  };

  const subtotal = cart.reduce((s, it) => s + it.line_total, 0);
  const total = Math.max(0, subtotal - Math.max(0, discount));

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setError(null);
    setCheckingOut(true);
    try {
      const saleSection: Section =
        activeSection === 'all'
          ? products.find((p) => p.id === cart[0].product_id)?.section || 'gym'
          : activeSection;

      const sale = await recordPosSale({
        section: saleSection,
        customerName: customerName.trim() || 'Walk-in Customer',
        customerPhone: customerPhone.trim() || null,
        items: cart,
        discount,
        paymentMethod,
        soldBy: profile?.id,
      });

      setReceipt(buildPosReceipt(sale));
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setDiscount(0);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setCheckingOut(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodSku.trim() || !prodName.trim()) return;
    await saveProduct({
      sku: prodSku.trim().toUpperCase(),
      name: prodName.trim(),
      category: prodCat.trim() || 'General',
      section: isOwner ? prodSection : writableSection,
      price: Number(prodPrice) || 0,
      cost_price: Number(prodCost) || 0,
      stock_qty: Number(prodStock) || 0,
      low_stock_threshold: 5,
      is_active: true,
    });
    setProdSku('');
    setProdName('');
    setShowAddProduct(false);
    await loadData();
  };

  const handleQuickRestock = async (prod: SupplementProduct, addUnits: number) => {
    await saveProduct({ ...prod, stock_qty: prod.stock_qty + addUnits });
    await loadData();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Product Catalog & Stock */}
        <div className="space-y-4 lg:col-span-8">
          <div className="surface-card flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4">
            <div className="flex items-center gap-2.5">
              <Package className="h-5 w-5 text-amber-500" />
              <div>
                <h2 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                  Supplements &amp; Martial Arts Gear POS
                </h2>
                <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
                  Track supplement &amp; gear sales with automatic stock updates.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAddProduct((s) => !s)}
              className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold tracking-tight"
            >
              <Plus className="h-4 w-4" /> Add Product
            </button>
          </div>

          {showAddProduct && (
            <form
              onSubmit={handleAddProduct}
              className="grid grid-cols-2 gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4 sm:grid-cols-4"
            >
              <input
                type="text"
                required
                placeholder="SKU (e.g. SUP-09)"
                value={prodSku}
                onChange={(e) => setProdSku(e.target.value)}
                className="hairline-border rounded-xl bg-white px-2.5 py-2 font-mono text-xs uppercase dark:bg-[#18181B]"
              />
              <input
                type="text"
                required
                placeholder="Product Name"
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                className="hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
              />
              <input
                type="text"
                placeholder="Category"
                value={prodCat}
                onChange={(e) => setProdCat(e.target.value)}
                className="hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
              />
              <select
                value={prodSection}
                disabled={!isOwner}
                onChange={(e) => setProdSection(e.target.value as Section)}
                className="hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
              >
                <option value="gym">Gym</option>
                <option value="boxing">Boxing</option>
                <option value="karate">Karate</option>
              </select>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                placeholder={`Sale Price (${cur})`}
                value={prodPrice === 0 ? '' : prodPrice}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const { display, numeric } = parseCleanNumberInput(e.target.value);
                  e.currentTarget.value = display;
                  setProdPrice(numeric);
                }}
                className="tnum hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
              />
              <input
                type="number"
                inputMode="numeric"
                min={0}
                placeholder={`Cost Price (${cur})`}
                value={prodCost === 0 ? '' : prodCost}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const { display, numeric } = parseCleanNumberInput(e.target.value);
                  e.currentTarget.value = display;
                  setProdCost(numeric);
                }}
                className="tnum hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
              />
              <input
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="Opening Stock"
                value={prodStock === 0 ? '' : prodStock}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const { display, numeric } = parseCleanNumberInput(e.target.value);
                  e.currentTarget.value = display;
                  setProdStock(numeric);
                }}
                className="tnum hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
              >
                Save Product
              </button>
            </form>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="surface-card shimmer-card h-44 rounded-2xl" />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
              <Package className="mb-3 h-10 w-10 text-zinc-500 opacity-50" />
              <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                No Supplements or Gear Listed Yet
              </h3>
              <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-[#A1A1AA]">
                Add protein tubs, boxing gloves, wraps, or karate uniforms to track inventory and
                process POS sales.
              </p>
              <button
                type="button"
                onClick={() => setShowAddProduct(true)}
                className="btn-brand mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
              >
                <Plus className="h-4 w-4" /> Add First Product
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {products.map((prod) => {
                const lowStock = prod.stock_qty <= prod.low_stock_threshold;
                const out = prod.stock_qty <= 0;
                return (
                  <div
                    key={prod.id}
                    className="surface-card flex flex-col justify-between rounded-2xl p-4 transition hover:-translate-y-0.5 hover:border-amber-500/35 dark:hover:bg-[#18181B]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <SectionBadge section={prod.section} />
                        <span className="tnum font-mono text-[10px] text-zinc-500 dark:text-[#A1A1AA]">
                          {prod.sku}
                        </span>
                      </div>
                      <h3 className="mt-2.5 text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                        {prod.name}
                      </h3>
                      <div className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        {prod.category}
                      </div>
                    </div>

                    <div className="mt-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="tnum text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                          {formatCurrency(prod.price, cur)}
                        </span>
                        <span
                          className={`tnum inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            out
                              ? 'border-red-500/25 bg-red-500/12 text-red-500'
                              : lowStock
                                ? 'border-amber-500/25 bg-amber-500/12 text-amber-500'
                                : 'border-emerald-500/25 bg-emerald-500/12 text-emerald-500'
                          }`}
                        >
                          {lowStock && <AlertTriangle className="h-3 w-3" />}
                          Stock: {prod.stock_qty}
                        </span>
                      </div>

                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={out}
                          onClick={() => addToCart(prod)}
                          className="btn-brand flex-1 rounded-xl py-2 text-xs font-bold tracking-tight transition disabled:opacity-40"
                        >
                          + Add to Cart
                        </button>
                        <button
                          type="button"
                          title="Quick Restock +5"
                          onClick={() => void handleQuickRestock(prod, 5)}
                          className="tnum surface-elevated rounded-xl px-2.5 py-2 text-[11px] font-semibold text-zinc-700 transition hover:brightness-110 dark:text-[#F4F4F5]"
                        >
                          +5
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: POS Cart & Checkout */}
        <div className="surface-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-4">
          <div className="space-y-4">
            <div className="hairline-b flex items-center justify-between pb-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-5 w-5 text-emerald-500" />
                <h3 className="tnum text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                  POS Cart ({cart.reduce((s, i) => s + i.qty, 0)})
                </h3>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs font-semibold text-red-500 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-500">
                {error}
              </div>
            )}

            {cart.length === 0 ? (
              <div className="surface-elevated flex flex-col items-center justify-center rounded-xl py-9 text-center">
                <ShoppingCart className="mb-2 h-7 w-7 text-zinc-500 opacity-50" />
                <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
                  Cart is empty
                </div>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                  Select products on the left to add them to checkout.
                </p>
              </div>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {cart.map((item) => (
                  <div
                    key={item.product_id}
                    className="surface-elevated flex items-center justify-between gap-2 rounded-xl p-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                        {item.name}
                      </div>
                      <div className="tnum text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        {formatCurrency(item.unit_price, cur)} × {item.qty}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product_id, -1)}
                        className="hairline-border rounded-md p-1 transition hover:bg-zinc-200 dark:hover:bg-[#111114]"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="tnum w-5 text-center font-bold">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product_id, 1)}
                        className="hairline-border rounded-md p-1 transition hover:bg-zinc-200 dark:hover:bg-[#111114]"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product_id, -item.qty)}
                        className="ml-1 text-red-500 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="hairline-t space-y-2.5 pt-3">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer / Member Name (optional)"
                className="hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-[#18181B]"
              />
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="WhatsApp Phone (optional for receipt)"
                className="tnum hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-[#18181B]"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                    Discount ({cur})
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={discount === 0 ? '' : discount}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const { display, numeric } = parseCleanNumberInput(e.target.value);
                      e.currentTarget.value = display;
                      setDiscount(numeric);
                    }}
                    placeholder="0"
                    aria-label={`Discount (${cur})`}
                    className="tnum hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-[#18181B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-[#18181B]"
                  >
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="mobile_wallet">Mobile Wallet</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="hairline-t mt-4 space-y-3 pt-4">
            <div className="tnum space-y-1 text-xs">
              <div className="flex justify-between text-zinc-500 dark:text-[#A1A1AA]">
                <span>Subtotal</span>
                <span>{formatCurrency(subtotal, cur)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-amber-500">
                  <span>Discount</span>
                  <span>-{formatCurrency(discount, cur)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                <span>Total</span>
                <span>{formatCurrency(total, cur)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={cart.length === 0 || checkingOut}
              onClick={() => void handleCheckout()}
              className="w-full rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:border disabled:border-zinc-300 disabled:bg-zinc-200 disabled:text-zinc-500 disabled:shadow-none dark:disabled:border-white/[0.08] dark:disabled:bg-zinc-800/90 dark:disabled:text-zinc-400"
            >
              {checkingOut ? 'Processing Sale...' : 'Complete Sale & Update Stock'}
            </button>
          </div>
        </div>
      </div>

      {/* Recent POS Sales Table */}
      <div className="surface-card rounded-2xl">
        <div className="hairline-b px-5 py-3.5 text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
          Recent POS Sales
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="hairline-b bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:bg-[#18181B]/70 dark:text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Receipt #</th>
                <th className="px-4 py-2.5 font-semibold">Customer</th>
                <th className="px-4 py-2.5 font-semibold">Items</th>
                <th className="px-4 py-2.5 font-semibold">Total</th>
                <th className="px-4 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {loading ? (
                [1, 2, 3].map((n) => (
                  <tr key={n}>
                    <td colSpan={5} className="px-4 py-3">
                      <div className="shimmer-card h-10 rounded-xl" />
                    </td>
                  </tr>
                ))
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-1.5 text-zinc-500">
                      <ShoppingCart className="h-7 w-7 opacity-50" />
                      <div className="text-xs font-bold text-zinc-700 dark:text-[#F4F4F5]">
                        No POS Sales Recorded Yet
                      </div>
                      <p className="max-w-sm text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        Add supplements or gear to the cart above and complete a checkout to see
                        sales receipts here.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                sales.map((s) => (
                  <tr
                    key={s.id}
                    className="transition hover:bg-zinc-50 dark:hover:bg-[#18181B]"
                  >
                    <td className="tnum px-4 py-3 font-mono font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                      {s.receipt_no}
                      <div className="font-sans text-[10px] font-normal text-zinc-500 dark:text-[#A1A1AA]">
                        {formatDateShort(s.sold_at)} {formatTimeShort(s.sold_at)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                        {s.customer_name}
                      </div>
                      <div className="mt-0.5">
                        <SectionBadge section={s.section} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-500 dark:text-[#A1A1AA]">
                      {s.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}
                    </td>
                    <td className="tnum px-4 py-3 font-bold text-emerald-500">
                      {formatCurrency(s.total_amount, cur)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setReceipt(buildPosReceipt(s))}
                        className="btn-brand inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold"
                      >
                        <Printer className="h-3.5 w-3.5" /> Receipt
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ThermalReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
};

function buildPosReceipt(sale: PosSale): ReceiptData {
  return {
    type: 'pos',
    receipt_no: sale.receipt_no,
    date_iso: sale.sold_at,
    section: sale.section,
    customer_name: sale.customer_name,
    phone: sale.customer_phone || undefined,
    payment_method: sale.payment_method,
    items: sale.items.map((it) => ({
      label: it.name,
      qty: it.qty,
      amount: it.line_total,
    })),
    subtotal: sale.subtotal,
    discount: sale.discount,
    total: sale.total_amount,
    amount_paid: sale.total_amount,
    balance_due: 0,
  };
}
