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
import { formatCurrency, formatDateShort, formatTimeShort } from '@/lib/dateUtils';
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
  const cur = branding.currency_symbol || 'Rs.';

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
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-indigo-500" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Supplements & Martial Arts Gear POS
                </h2>
                <p className="text-xs text-slate-500">
                  Track supplement &amp; gear sales with automatic stock updates.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAddProduct((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-4 w-4" /> Add Product
            </button>
          </div>

          {showAddProduct && (
            <form
              onSubmit={handleAddProduct}
              className="grid grid-cols-2 gap-3 rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 sm:grid-cols-4"
            >
              <input
                type="text"
                required
                placeholder="SKU (e.g. SUP-09)"
                value={prodSku}
                onChange={(e) => setProdSku(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs uppercase dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="text"
                required
                placeholder="Product Name"
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="text"
                placeholder="Category"
                value={prodCat}
                onChange={(e) => setProdCat(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <select
                value={prodSection}
                disabled={!isOwner}
                onChange={(e) => setProdSection(e.target.value as Section)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="gym">Gym</option>
                <option value="boxing">Boxing</option>
                <option value="karate">Karate</option>
              </select>
              <input
                type="number"
                min={0}
                placeholder="Sale Price"
                value={prodPrice}
                onChange={(e) => setProdPrice(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="number"
                min={0}
                placeholder="Cost Price"
                value={prodCost}
                onChange={(e) => setProdCost(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="number"
                min={0}
                placeholder="Opening Stock"
                value={prodStock}
                onChange={(e) => setProdStock(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Save Product
              </button>
            </form>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
              <Package className="mb-3 h-10 w-10 text-slate-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                No Supplements or Gear Listed Yet
              </h3>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Add protein tubs, boxing gloves, wraps, or karate uniforms to track inventory and
                process POS sales.
              </p>
              <button
                type="button"
                onClick={() => setShowAddProduct(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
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
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <SectionBadge section={prod.section} />
                        <span className="font-mono text-[10px] text-slate-400">{prod.sku}</span>
                      </div>
                      <h3 className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
                        {prod.name}
                      </h3>
                      <div className="text-[11px] text-slate-500">{prod.category}</div>
                    </div>

                    <div className="mt-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-base font-extrabold text-indigo-600 dark:text-indigo-400">
                          {formatCurrency(prod.price, cur)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            out
                              ? 'bg-rose-500/15 text-rose-500'
                              : lowStock
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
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
                          className="flex-1 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
                        >
                          + Add to Cart
                        </button>
                        <button
                          type="button"
                          title="Quick Restock +5"
                          onClick={() => void handleQuickRestock(prod, 5)}
                          className="rounded-xl border border-slate-300 px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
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
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-5 w-5 text-emerald-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  POS Cart ({cart.reduce((s, i) => s + i.qty, 0)})
                </h3>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs font-semibold text-rose-500 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-500">
                {error}
              </div>
            )}

            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Click products on the left to add them to the POS cart.
              </div>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {cart.map((item) => (
                  <div
                    key={item.product_id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-900 dark:text-white">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatCurrency(item.unit_price, cur)} × {item.qty}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product_id, -1)}
                        className="rounded-md border border-slate-300 p-1 dark:border-slate-700"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-5 text-center font-bold">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product_id, 1)}
                        className="rounded-md border border-slate-300 p-1 dark:border-slate-700"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product_id, -item.qty)}
                        className="ml-1 text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer / Member Name (optional)"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="WhatsApp Phone (optional for receipt)"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Discount ({cur})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={discount === 0 ? '' : discount}
                    onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                    placeholder={`Discount (${cur})`}
                    aria-label={`Discount (${cur})`}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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

          <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span>{formatCurrency(subtotal, cur)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-amber-500">
                  <span>Discount</span>
                  <span>-{formatCurrency(discount, cur)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold text-slate-900 dark:text-white">
                <span>Total</span>
                <span>{formatCurrency(total, cur)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={cart.length === 0 || checkingOut}
              onClick={() => void handleCheckout()}
              className="w-full rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white shadow-md transition hover:bg-emerald-500 disabled:opacity-40"
            >
              {checkingOut ? 'Processing Sale...' : 'Complete Sale & Deduct Stock'}
            </button>
          </div>
        </div>
      </div>

      {/* Recent POS Sales Table */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900 dark:border-slate-800 dark:text-white">
          Recent POS Sales
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th className="px-4 py-2.5">Receipt #</th>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5">Items</th>
                <th className="px-4 py-2.5">Total</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sales.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center">
                    <div className="flex flex-col items-center justify-center gap-1.5 text-slate-500">
                      <ShoppingCart className="h-7 w-7 opacity-50" />
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        No POS Sales Recorded Yet
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Add supplements or gear to the cart above and complete a checkout to see
                        sales receipts here.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                sales.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-mono font-semibold">
                      {s.receipt_no}
                      <div className="font-sans text-[10px] font-normal text-slate-500">
                        {formatDateShort(s.sold_at)} {formatTimeShort(s.sold_at)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{s.customer_name}</div>
                      <SectionBadge section={s.section} />
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {s.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}
                    </td>
                    <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(s.total_amount, cur)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setReceipt(buildPosReceipt(s))}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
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
