// Play Store screenshots for Nutrition Life: the made-up sample data loaded
// into the app and the screens to capture. Used by
// .github/workflows/store-screenshots.yml; nothing here ships in the app.
module.exports = {
  seed: function () {
    var pad = function (n) { return String(n).padStart(2, "0"); };
    var day = function (offset) {
      var d = new Date(); d.setDate(d.getDate() - offset);
      return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    };
    var id = 1000;
    var food = function (offset, meal, desc, serving) {
      return { id: id++, date: day(offset), meal: meal, desc: desc, serving: serving, synced: false };
    };
    var log = [
      food(0, "Breakfast", "Oatmeal with blueberries and peanut butter", "Medium"),
      food(0, "Breakfast", "Black coffee", "Large"),
      food(0, "Lunch", "Grilled chicken salad with avocado", "Large"),
      food(0, "Snack", "Greek yogurt and an apple", "Small"),
      food(1, "Breakfast", "Two eggs and wheat toast", "Medium"),
      food(1, "Lunch", "Turkey sandwich", "Medium"),
      food(1, "Dinner", "Salmon, rice and broccoli", "Large"),
      food(2, "Dinner", "Chicken stir fry", "Medium")
    ];
    var weights = [];
    [14, 12, 10, 8, 6, 4, 2, 0].forEach(function (o, i) {
      weights.push({ date: day(o), v: Math.round((184.6 - i * 0.6) * 10) / 10, unit: "lbs", phase: "", note: "" });
    });
    return {
      local: { vs_welcome_seen: "1" },
      storage: {
        ft_profile: { gender: "female", heightIn: "66", startWeight: "186", metric: false, goalWeight: "165", goalBF: "", birthdate: "1991-04-12", manualAge: "" },
        ft_nutrition_log: log,
        ft_water: [
          { date: day(0), amount: 16, id: 1 },
          { date: day(0), amount: 20, id: 2 },
          { date: day(0), amount: 12, id: 3 }
        ],
        ft_weights: weights
      }
    };
  },
  shots: [
    { name: "today", steps: [{ top: true }] },
    { name: "log-a-meal", steps: [{ type: "e.g. 6oz sweet potato", text: "2 scrambled eggs, wheat toast and an orange" }, { scrollTo: "2 scrambled eggs" }, { scroll: -400 }] },
    { name: "estimate", steps: [{ click: "Log Breakfast", wait: 2500 }, { click: "Show today's food log", wait: 1800 }, { top: true }, { scrollTo: "Hide today's food log" }, { scroll: -60 }] },
    { name: "todays-log", steps: [{ scroll: 700 }] },
    { name: "todays-log-more", steps: [{ scroll: 700 }] },
    { name: "goals", steps: [{ top: true }, { click: "\u2699", wait: 1800 }, { click: "Nutrition", nth: "last", wait: 1500 }] },
    { name: "privacy", steps: [{ click: "Privacy", nth: "last", wait: 1500 }] }
  ]
};
