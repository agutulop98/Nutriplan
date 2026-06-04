import { useState } from "react";
import { Link } from "react-router";
import { Search as SearchIcon, Clock, Flame, Heart, Calendar, Check } from "lucide-react";
import { toast } from "sonner";
import { allRecipes } from "../data/recipes";
import { useApp } from "../context/AppContext";

export function Search() {
  const { favorites, toggleFavorite } = useApp();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("Todas");
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>("Todas");
  const [selectedTimeRange, setSelectedTimeRange] = useState<string>("Todas");
  const [addedToPlanner, setAddedToPlanner] = useState<number[]>([1]);

  const categories = ["Todas", "Desayuno", "Comida", "Cena", "Snack"];
  const difficulties = ["Todas", "Muy fácil", "Fácil", "Media"];
  const timeRanges = ["Todas", "0-15 min", "15-30 min", "30+ min"];

  const filteredRecipes = allRecipes.filter((recipe) => {
    const matchesSearch = recipe.name
      .toLowerCase()
      .includes(searchTerm.toLowerCase());
    const matchesCategory =
      selectedCategory === "Todas" || recipe.category === selectedCategory;
    const matchesDifficulty =
      selectedDifficulty === "Todas" || recipe.difficulty === selectedDifficulty;
    const matchesTimeRange =
      selectedTimeRange === "Todas" ||
      (selectedTimeRange === "0-15 min" && recipe.timeRange === "0-15") ||
      (selectedTimeRange === "15-30 min" && recipe.timeRange === "15-30") ||
      (selectedTimeRange === "30+ min" && recipe.timeRange === "30+");
    return matchesSearch && matchesCategory && matchesDifficulty && matchesTimeRange;
  });

  const handleToggleFavorite = (id: number, name: string) => {
    const isAdding = !favorites.includes(id);
    toggleFavorite(id);
    toast.success(
      isAdding ? `"${name}" añadida a favoritos` : `"${name}" eliminada de favoritos`
    );
  };

  const addToPlanner = (id: number, name: string) => {
    if (!addedToPlanner.includes(id)) {
      setAddedToPlanner((prev) => [...prev, id]);
      toast.success(`"${name}" añadida al plan semanal`);
    } else {
      toast.info(`"${name}" ya está en el plan semanal`);
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="mb-8">
        <h1 className="mb-2">Buscar recetas</h1>
        <p className="text-muted-foreground">Encuentra la receta perfecta para ti</p>
      </div>

      <div className="bg-card rounded-xl shadow-sm p-6 mb-8 border border-border">
        <div className="flex gap-4 mb-6">
          <div className="flex-1 relative">
            <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
            <input
              type="text"
              placeholder="Buscar por nombre, ingrediente..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-12 pr-4 py-3 bg-input-background rounded-lg border border-border focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <p className="text-sm mb-3 text-muted-foreground">Tipo de comida</p>
            <div className="flex gap-2 flex-wrap">
              {categories.map((category) => (
                <button
                  key={category}
                  onClick={() => setSelectedCategory(category)}
                  className={`px-4 py-2 rounded-lg transition-all ${
                    selectedCategory === category
                      ? "bg-primary text-white shadow-md"
                      : "bg-secondary text-foreground hover:bg-secondary/80"
                  }`}
                >
                  {category}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-sm mb-3 text-muted-foreground">Dificultad</p>
            <div className="flex gap-2 flex-wrap">
              {difficulties.map((difficulty) => (
                <button
                  key={difficulty}
                  onClick={() => setSelectedDifficulty(difficulty)}
                  className={`px-4 py-2 rounded-lg transition-all ${
                    selectedDifficulty === difficulty
                      ? "bg-primary text-white shadow-md"
                      : "bg-secondary text-foreground hover:bg-secondary/80"
                  }`}
                >
                  {difficulty}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-sm mb-3 text-muted-foreground">Tiempo de preparación</p>
            <div className="flex gap-2 flex-wrap">
              {timeRanges.map((range) => (
                <button
                  key={range}
                  onClick={() => setSelectedTimeRange(range)}
                  className={`px-4 py-2 rounded-lg transition-all ${
                    selectedTimeRange === range
                      ? "bg-primary text-white shadow-md"
                      : "bg-secondary text-foreground hover:bg-secondary/80"
                  }`}
                >
                  {range}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mb-4 flex items-center justify-between">
        <p className="text-muted-foreground">
          {filteredRecipes.length}{" "}
          {filteredRecipes.length === 1 ? "receta encontrada" : "recetas encontradas"}
        </p>
        <div className="flex items-center gap-2 text-sm">
          <div className="flex items-center gap-2 px-3 py-1 bg-accent/10 rounded-lg">
            <Heart className="w-4 h-4 text-accent fill-current" />
            <span className="text-muted-foreground">{favorites.length} favoritos</span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1 bg-primary/10 rounded-lg">
            <Calendar className="w-4 h-4 text-primary" />
            <span className="text-muted-foreground">{addedToPlanner.length} en plan</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {filteredRecipes.map((recipe) => (
          <div
            key={recipe.id}
            className={`bg-card rounded-xl shadow-sm overflow-hidden hover:shadow-md transition-all border group relative ${
              addedToPlanner.includes(recipe.id) ? "border-primary" : "border-border"
            }`}
          >
            <Link to={`/recipe/${recipe.id}`} className="block">
              <div className="relative h-48 overflow-hidden">
                <img
                  src={recipe.image}
                  alt={recipe.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                {addedToPlanner.includes(recipe.id) ? (
                  <div className="absolute top-3 left-3 bg-primary/90 backdrop-blur-sm px-3 py-1 rounded-full text-sm text-white flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    En plan semanal
                  </div>
                ) : (
                  <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-sm px-3 py-1 rounded-full text-sm">
                    {recipe.category}
                  </div>
                )}
              </div>
              <div className="p-4">
                <h3 className="mb-2">{recipe.name}</h3>
                <div className="flex items-center justify-between text-sm text-muted-foreground mb-3">
                  <div className="flex items-center gap-1">
                    <Clock className="w-4 h-4" />
                    <span>{recipe.time} min</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Flame className="w-4 h-4" />
                    <span>{recipe.calories} kcal</span>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground mb-3">{recipe.difficulty}</p>
              </div>
            </Link>

            <div className="px-4 pb-4">
              <button
                onClick={(e) => {
                  e.preventDefault();
                  addToPlanner(recipe.id, recipe.name);
                }}
                className={`w-full py-2 rounded-lg transition-all text-sm flex items-center justify-center gap-2 ${
                  addedToPlanner.includes(recipe.id)
                    ? "bg-primary/10 text-primary"
                    : "bg-primary text-white hover:bg-primary/90"
                }`}
              >
                {addedToPlanner.includes(recipe.id) ? (
                  <>
                    <Check className="w-4 h-4" />
                    En plan semanal
                  </>
                ) : (
                  <>
                    <Calendar className="w-4 h-4" />
                    Añadir al plan
                  </>
                )}
              </button>
            </div>

            <button
              onClick={(e) => {
                e.preventDefault();
                handleToggleFavorite(recipe.id, recipe.name);
              }}
              className={`absolute top-3 right-3 p-2 rounded-full backdrop-blur-sm transition-all shadow-md ${
                favorites.includes(recipe.id)
                  ? "bg-accent text-white scale-110"
                  : "bg-white/90 text-muted-foreground hover:bg-accent hover:text-white"
              }`}
            >
              <Heart
                className={`w-4 h-4 ${favorites.includes(recipe.id) ? "fill-current" : ""}`}
              />
            </button>
          </div>
        ))}
      </div>

      {filteredRecipes.length === 0 && (
        <div className="text-center py-20">
          <div className="w-20 h-20 bg-secondary rounded-full flex items-center justify-center mx-auto mb-6">
            <SearchIcon className="w-10 h-10 text-muted-foreground" />
          </div>
          <h2 className="mb-2">No se encontraron recetas</h2>
          <p className="text-muted-foreground mb-8">
            Intenta ajustar tus filtros de búsqueda
          </p>
        </div>
      )}
    </div>
  );
}
