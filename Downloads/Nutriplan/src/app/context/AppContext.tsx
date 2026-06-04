import { createContext, useContext, useState, type ReactNode } from "react";

type MealEntry = { name: string; calories: number };
export type WeekPlan = Record<string, Record<string, MealEntry | null>>;

const defaultPlan: WeekPlan = {
  Lunes: {
    Desayuno: { name: "Bowl de acai", calories: 280 },
    Comida: { name: "Ensalada de quinoa", calories: 320 },
    Merienda: { name: "Yogurt con granola", calories: 180 },
    Cena: { name: "Salmón al horno", calories: 420 },
  },
  Martes: {
    Desayuno: { name: "Tostadas de aguacate", calories: 290 },
    Comida: { name: "Pasta integral con pesto", calories: 380 },
    Merienda: null,
    Cena: { name: "Ensalada César", calories: 350 },
  },
  Miércoles: {
    Desayuno: { name: "Batido verde", calories: 180 },
    Comida: { name: "Wraps de pollo", calories: 360 },
    Merienda: { name: "Hummus con crudités", calories: 220 },
    Cena: null,
  },
  Jueves: { Desayuno: null, Comida: null, Merienda: null, Cena: null },
  Viernes: { Desayuno: null, Comida: null, Merienda: null, Cena: null },
  Sábado: { Desayuno: null, Comida: null, Merienda: null, Cena: null },
  Domingo: { Desayuno: null, Comida: null, Merienda: null, Cena: null },
};

interface AppContextType {
  isAuthenticated: boolean;
  login: () => void;
  logout: () => void;
  favorites: number[];
  toggleFavorite: (id: number) => void;
  weekPlan: WeekPlan;
  addMealToPlanner: (day: string, mealType: string, meal: MealEntry) => void;
  removeMealFromPlanner: (day: string, mealType: string) => void;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [favorites, setFavorites] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [weekPlan, setWeekPlan] = useState<WeekPlan>(defaultPlan);

  const login = () => setIsAuthenticated(true);
  const logout = () => setIsAuthenticated(false);

  const toggleFavorite = (id: number) =>
    setFavorites((prev) =>
      prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]
    );

  const addMealToPlanner = (day: string, mealType: string, meal: MealEntry) =>
    setWeekPlan((prev) => ({
      ...prev,
      [day]: { ...prev[day], [mealType]: meal },
    }));

  const removeMealFromPlanner = (day: string, mealType: string) =>
    setWeekPlan((prev) => ({
      ...prev,
      [day]: { ...prev[day], [mealType]: null },
    }));

  return (
    <AppContext.Provider
      value={{
        isAuthenticated,
        login,
        logout,
        favorites,
        toggleFavorite,
        weekPlan,
        addMealToPlanner,
        removeMealFromPlanner,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
