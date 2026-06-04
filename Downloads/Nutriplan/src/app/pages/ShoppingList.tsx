import { useState } from "react";
import { Copy, Trash2, Check, ShoppingCart } from "lucide-react";
import { toast } from "sonner";

interface Ingredient {
  id: string;
  name: string;
  quantity: string;
  category: string;
  checked: boolean;
}

const initialIngredients: Ingredient[] = [
  // Verduras
  { id: "1", name: "Aguacate", quantity: "2 unidades", category: "Verduras", checked: false },
  { id: "2", name: "Tomates cherry", quantity: "200g", category: "Verduras", checked: false },
  { id: "3", name: "Pepino", quantity: "1 unidad", category: "Verduras", checked: false },
  { id: "4", name: "Lechuga", quantity: "1 unidad", category: "Verduras", checked: false },
  { id: "5", name: "Espinacas", quantity: "150g", category: "Verduras", checked: false },

  // Frutas
  { id: "6", name: "Plátanos", quantity: "4 unidades", category: "Frutas", checked: false },
  { id: "7", name: "Fresas", quantity: "250g", category: "Frutas", checked: false },
  { id: "8", name: "Arándanos", quantity: "150g", category: "Frutas", checked: false },
  { id: "9", name: "Limones", quantity: "3 unidades", category: "Frutas", checked: false },

  // Proteínas
  { id: "10", name: "Salmón fresco", quantity: "400g", category: "Proteínas", checked: false },
  { id: "11", name: "Pechuga de pollo", quantity: "500g", category: "Proteínas", checked: false },
  { id: "12", name: "Huevos", quantity: "12 unidades", category: "Proteínas", checked: false },

  // Lácteos
  { id: "13", name: "Yogurt natural", quantity: "500g", category: "Lácteos", checked: false },
  { id: "14", name: "Leche de almendras", quantity: "1 litro", category: "Lácteos", checked: false },
  { id: "15", name: "Queso feta", quantity: "200g", category: "Lácteos", checked: false },

  // Cereales y granos
  { id: "16", name: "Quinoa", quantity: "500g", category: "Cereales", checked: false },
  { id: "17", name: "Avena", quantity: "500g", category: "Cereales", checked: false },
  { id: "18", name: "Pasta integral", quantity: "500g", category: "Cereales", checked: false },
  { id: "19", name: "Pan integral", quantity: "1 unidad", category: "Cereales", checked: false },
  { id: "20", name: "Granola", quantity: "300g", category: "Cereales", checked: false },

  // Otros
  { id: "21", name: "Aceite de oliva", quantity: "500ml", category: "Otros", checked: false },
  { id: "22", name: "Pulpa de açaí", quantity: "200g", category: "Otros", checked: false },
  { id: "23", name: "Cilantro fresco", quantity: "1 manojo", category: "Otros", checked: false },
  { id: "24", name: "Coco rallado", quantity: "100g", category: "Otros", checked: false },
];

const categories = ["Verduras", "Frutas", "Proteínas", "Lácteos", "Cereales", "Otros"];

export function ShoppingList() {
  const [ingredients, setIngredients] = useState<Ingredient[]>(initialIngredients);

  const toggleIngredient = (id: string) => {
    setIngredients(prev =>
      prev.map(ing =>
        ing.id === id ? { ...ing, checked: !ing.checked } : ing
      )
    );
  };

  const copyList = () => {
    const listText = categories
      .map(category => {
        const items = ingredients.filter(ing => ing.category === category && !ing.checked);
        if (items.length === 0) return "";
        return `${category}:\n${items.map(item => `- ${item.name} (${item.quantity})`).join("\n")}`;
      })
      .filter(text => text !== "")
      .join("\n\n");

    navigator.clipboard.writeText(listText);
    toast.success("Lista copiada al portapapeles");
  };

  const clearCompleted = () => {
    setIngredients(prev => prev.filter(ing => !ing.checked));
    toast.success("Ingredientes comprados eliminados");
  };

  const clearAll = () => {
    setIngredients([]);
    toast.success("Lista de compras limpiada");
  };

  const getStats = () => {
    const total = ingredients.length;
    const checked = ingredients.filter(ing => ing.checked).length;
    const pending = total - checked;
    return { total, checked, pending };
  };

  const stats = getStats();

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="mb-8">
        <h1 className="mb-2">Lista de la compra</h1>
        <p className="text-muted-foreground">
          Ingredientes generados desde tu plan semanal
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-card rounded-xl shadow-sm p-6 border border-border">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
              <ShoppingCart className="w-5 h-5 text-primary" />
            </div>
            <h3>Total</h3>
          </div>
          <p className="text-3xl">{stats.total}</p>
          <p className="text-muted-foreground text-sm">ingredientes</p>
        </div>

        <div className="bg-card rounded-xl shadow-sm p-6 border border-border">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-accent/10 rounded-lg flex items-center justify-center">
              <Check className="w-5 h-5 text-accent" />
            </div>
            <h3>Comprados</h3>
          </div>
          <p className="text-3xl">{stats.checked}</p>
          <p className="text-muted-foreground text-sm">marcados</p>
        </div>

        <div className="bg-card rounded-xl shadow-sm p-6 border border-border">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
              <ShoppingCart className="w-5 h-5 text-primary" />
            </div>
            <h3>Pendientes</h3>
          </div>
          <p className="text-3xl">{stats.pending}</p>
          <p className="text-muted-foreground text-sm">por comprar</p>
        </div>
      </div>

      <div className="flex gap-4 mb-6">
        <button
          onClick={copyList}
          className="flex items-center gap-2 px-6 py-3 bg-primary text-white rounded-lg hover:bg-primary/90 transition-all shadow-md"
        >
          <Copy className="w-5 h-5" />
          Copiar lista
        </button>
        <button
          onClick={clearCompleted}
          className="flex items-center gap-2 px-6 py-3 bg-secondary text-foreground rounded-lg hover:bg-secondary/80 transition-all"
          disabled={stats.checked === 0}
        >
          <Check className="w-5 h-5" />
          Limpiar comprados
        </button>
        <button
          onClick={clearAll}
          className="flex items-center gap-2 px-6 py-3 bg-destructive/10 text-destructive rounded-lg hover:bg-destructive/20 transition-all"
        >
          <Trash2 className="w-5 h-5" />
          Limpiar todo
        </button>
      </div>

      {ingredients.length === 0 ? (
        <div className="text-center py-20">
          <div className="w-20 h-20 bg-secondary rounded-full flex items-center justify-center mx-auto mb-6">
            <ShoppingCart className="w-10 h-10 text-muted-foreground" />
          </div>
          <h2 className="mb-2">Lista vacía</h2>
          <p className="text-muted-foreground mb-8">
            Añade recetas a tu plan semanal para generar tu lista de compras
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {categories.map(category => {
            const categoryItems = ingredients.filter(ing => ing.category === category);
            if (categoryItems.length === 0) return null;

            return (
              <div key={category} className="bg-card rounded-xl shadow-sm p-6 border border-border">
                <h2 className="mb-4 flex items-center gap-2">
                  <span>{getCategoryEmoji(category)}</span>
                  {category}
                  <span className="text-sm text-muted-foreground ml-2">
                    ({categoryItems.filter(i => !i.checked).length} pendientes)
                  </span>
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {categoryItems.map(ingredient => (
                    <label
                      key={ingredient.id}
                      className={`flex items-center gap-3 p-4 rounded-lg cursor-pointer transition-all ${
                        ingredient.checked
                          ? "bg-secondary/50"
                          : "bg-secondary hover:bg-secondary/80"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={ingredient.checked}
                        onChange={() => toggleIngredient(ingredient.id)}
                        className="w-5 h-5 rounded border-2 border-primary text-primary focus:ring-primary"
                      />
                      <div className="flex-1">
                        <p
                          className={
                            ingredient.checked
                              ? "line-through text-muted-foreground"
                              : ""
                          }
                        >
                          {ingredient.name}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {ingredient.quantity}
                        </p>
                      </div>
                      {ingredient.checked && (
                        <Check className="w-5 h-5 text-primary" />
                      )}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {ingredients.length > 0 && (
        <div className="mt-8 bg-primary/10 border border-primary/20 rounded-xl p-6">
          <h3 className="text-primary mb-2">💡 Consejo</h3>
          <p className="text-muted-foreground">
            Organiza tu compra por categorías para ahorrar tiempo en el supermercado.
            Marca los ingredientes que ya tengas en casa para evitar compras duplicadas.
          </p>
        </div>
      )}
    </div>
  );
}

function getCategoryEmoji(category: string): string {
  const emojis: Record<string, string> = {
    Verduras: "🥬",
    Frutas: "🍎",
    Proteínas: "🥩",
    Lácteos: "🥛",
    Cereales: "🌾",
    Otros: "🛒",
  };
  return emojis[category] || "📦";
}
