import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

// The home page asks which made-up cars it may offer. No backend runs here, so answer for it.
test.beforeEach(({ page }) =>
  page.route("**/api/v1/vehicles/sample-cars", (route) => route.fulfill({ json: { plates: [] } })),
);

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const MOCK_AUDIT_PAYLOAD = {
  vehicle: {
    registrationNumber: "YP17KRI",
    make: "FORD",
    model: "FIESTA",
    yearOfManufacture: 2017,
    colour: "SILVER",
    fuelType: "PETROL",
    engineCapacityCc: 998,
    co2Emissions: 99,
    euroStatus: "EURO 6",
    taxStatus: "Taxed",
    motStatus: "Valid",
    bodyArchetype: "unknown",
    taxDueDate: "2027-03-01",
    motExpiryDate: "2027-03-14",
    dateOfLastV5CIssued: "2022-05-10",
    markedForExport: false,
    monthOfFirstRegistration: "2017-03",
  },
  motHistory: [
    {
      testNumber: "1001",
      completedDate: "2024-03-14",
      result: "PASSED",
      odometerMiles: 42100,
      defects: [],
      expiryDate: "2025-03-13",
      odometerUnit: "mi",
      odometerAvailable: true,
      completedAtUtc: "2024-03-14T10:00:00Z",
    },
    {
      testNumber: "1002",
      completedDate: "2025-03-14",
      result: "PASSED",
      odometerMiles: 51250,
      defects: [
        {
          text: "Nearside front brake disc worn, pitted or scored",
          severity: "ADVISORY",
          zone: "front_left_brake",
        },
      ],
      expiryDate: "2026-03-13",
      odometerUnit: "mi",
      odometerAvailable: true,
      completedAtUtc: "2025-03-14T11:30:00Z",
    },
  ],
  motHistoryRead: true,
  verification: {
    ulezStatus: "Compliant",
    ulezCompliant: true,
    ulezReason: "EURO 6 petrol/hybrid meets UK ULEZ standard (Euro 4+).",
    clockingDetected: false,
    clockingFlags: [],
    averageAnnualMiles: 9150,
  },
  provenance: {
    vehicleSource: "live-production",
    motSource: "live",
  },
};

const ANSWER = {
  runId: "12345678-aaaa-bbbb-cccc-1234567890ab",
  handoff: {
    fromAgent: "Kerbscope Orchestrator",
    toAgent: "Kerbscope MOT & History Analyst",
    toAgentId: "mot-history-analyst",
    intent: "vehicle-mot-and-history",
    reasonCode: "registration-audit-requested",
  },
  status: "Completed",
  summary: "The latest MOT was a pass with one advisory.",
  effectiveTools: [],
  toolReceipts: [],
  citations: [],
  requiresHumanApproval: false,
  approvalNote: null,
  events: [],
  draftLetter: null,
};

for (const [width, height] of [
  [360, 740],
  [390, 844],
  [768, 1024],
  [820, 1180],
  [844, 390],
  [1024, 768],
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`the home page fits at ${width} x ${height}, with nothing too small to press`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const smallTargets = await page.evaluate(() =>
      Array.from(document.querySelectorAll("button, a, input"))
        .map((el) => {
          const { width, height } = el.getBoundingClientRect();
          return [el.textContent || el.id, Math.min(width, height)] as const;
        })
        .filter(([, size]) => size > 0 && size < 44),
    );
    expect(smallTargets).toEqual([]);
    if (height >= 700) {
      await expect(page.getByRole("button", { name: "Check this car" })).toBeInViewport({
        ratio: 1,
      });
    }
  });
}

test("a demo with made-up cars offers one to try, and still fits a phone", async ({ page }) => {
  await page.route("**/api/v1/vehicles/sample-cars", (route) =>
    route.fulfill({ json: { plates: ["YP17 KRI"] } }),
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Try YP17 KRI" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check this car" })).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test("the reason a check failed is on the screen", async ({ page }) => {
  await page.route("**/api/v1/vehicles/audit", (route) => route.fulfill({ status: 503 }));
  for (const [width, height] of [
    [1024, 768],
    [360, 740],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Number plate", { exact: true }).fill("AB12");
    await page.getByRole("button", { name: "Check this car" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "We could not check" })).toBeInViewport({
      ratio: 1,
    });
  }
});

test("the colours follow the device until the person chooses", async ({ page }) => {
  const background = (rgb: string) =>
    expect(page.locator("html")).toHaveCSS("background-color", rgb);
  const LIGHT = "rgb(246, 247, 249)";
  const DARK = "rgb(17, 18, 21)";
  // The colours must be right before React starts, so its files never arrive on this first visit.
  await page.route("**/_next/static/chunks/**/*.js", (route) => route.abort());
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/quote", { waitUntil: "commit" });
  await background(LIGHT);
  await page.unroute("**/_next/static/chunks/**/*.js");

  await page.goto("/quote");
  await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
  await page.emulateMedia({ colorScheme: "dark" });
  await background(DARK);
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await background(LIGHT);

  // The choice stays on the next page and visit, whatever the device does.
  await page.goto("/");
  await background(LIGHT);
  await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
  // Wait until the page has heard about each change, or the last check would prove nothing.
  await page.evaluate(() => {
    const device = window.matchMedia("(prefers-color-scheme: light)");
    device.addEventListener("change", () => {
      document.body.dataset.heard = device.matches ? "light" : "dark";
    });
  });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("body")).toHaveAttribute("data-heard", colorScheme);
    await background(LIGHT);
  }
});

test("every page has the logo, the main links and the footer, and fits a small phone", async ({
  page,
}) => {
  await page.route("**/api/v1/vehicles/audit", (route) =>
    route.fulfill({ json: MOCK_AUDIT_PAYLOAD }),
  );
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ["/", "/quote", "/rights", "/cases/YP17KRI", "/nothing-here"]) {
    await page.goto(path);
    const header = page.getByRole("banner");
    await expect(header.getByText("Kerbscope", { exact: true }).locator("svg")).toBeVisible();
    await expect(
      header.getByRole("link", {
        name: ["/quote", "/rights"].includes(path) ? "Check a car" : "Garage quote",
      }),
    ).toBeVisible();
    expect((await header.boundingBox())!.height, `one row on ${path}`).toBeLessThan(72);
    const footer = page.getByRole("contentinfo");
    await expect(footer).toContainText("not part of DVLA, DVSA or GOV.UK");
    for (const name of [
      "Check a car",
      "Garage quote",
      "Your rights",
      "Open Government Licence v3.0",
    ]) {
      await expect(footer.getByRole("link", { name })).toBeVisible();
    }
    // The car page hides what does not fit, so also check where the last button ends. The second
    // time, the text is twice as large.
    for (const size of ["100%", "200%"]) {
      await page.evaluate((fontSize) => {
        document.documentElement.style.fontSize = fontSize;
      }, size);
      const theme = (await header.getByRole("button", { name: /^Switch to/ }).boundingBox())!;
      expect(theme.x + theme.width, `${path} at ${size}`).toBeLessThanOrEqual(360);
    }
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  }
});

for (const width of [768, 1024, 1280]) {
  test(`the footer links stay on the screen with very large text at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/rights");
    for (const size of ["100%", "200%"]) {
      await page.evaluate((fontSize) => {
        document.documentElement.style.fontSize = fontSize;
      }, size);
      const ends = await page
        .getByRole("contentinfo")
        .getByRole("link")
        .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().right));
      expect(ends).toHaveLength(4);
      expect(Math.max(...ends), size).toBeLessThanOrEqual(width);
    }
  });
}

const askBox = (page: Page) => page.getByRole("textbox", { name: /number plate$/ });

/** Opens the chat with a car already checked. */
async function checkedCar(page: Page) {
  await page.route("**/api/v1/vehicles/audit", (route) =>
    route.fulfill({ json: MOCK_AUDIT_PAYLOAD }),
  );
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Number plate", { exact: true }).fill("YP17 KRI");
  await page.getByRole("button", { name: "Check this car" }).click();
  await expect(page.getByRole("article", { name: "Result for YP17KRI" })).toBeVisible();
}

/** Answers the four rights questions, and waits for the result. */
async function answerRights(page: Page) {
  await page.route("**/api/v1/verifiers/cra-window", (route) =>
    route.fulfill({
      json: {
        tier: "ShortTermRightToReject",
        daysSincePurchase: 0,
        daysRemainingInCurrentWindow: 30,
        creditCardLiability: "NotCreditCard",
        statutoryCitation: "",
        summary: "",
        lastDayToReject: "2099-04-09",
        lastDayOfSixMonths: "2099-09-09",
      },
    }),
  );
  const today = await page.evaluate(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }),
  );
  await page.getByLabel("A dealer", { exact: true }).check();
  await page.getByLabel("When did you get the car?").fill(today);
  await page.getByLabel("When did you first notice the fault?").fill(today);
  await page.getByLabel("Hire purchase (HP)").check();
  await page.getByRole("button", { name: "Check my rights" }).click();
  await expect(page.getByText("You are here")).toBeVisible();
}

/** Fills in the newest quote, checks it and writes the message. */
async function answerQuote(page: Page) {
  await page.route("**/api/v1/verifiers/quote-check", (route) =>
    route.fulfill({
      json: {
        subtotalExVatGbp: 12345.67,
        vatAmountGbp: 2469.13,
        totalGbp: 14814.8,
        vatDifferenceGbp: 0,
        totalDifferenceGbp: 100,
        result: "WrongTotal",
      },
    }),
  );
  const quote = page.getByRole("article", { name: /^Garage quote/ }).last();
  await quote.getByLabel("What is it for? (optional)").first().fill("Front brake discs");
  await quote.getByLabel("Price, in pounds").first().fill("12345.67");
  await quote.getByLabel("Total on the quote, in pounds (optional)").fill("14914.80");
  await quote.getByRole("button", { name: "Check the sums and the MOT" }).click();
  const heading = quote.getByRole("heading", { name: /^The total is £100.00 more/ });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await quote.getByRole("button", { name: "Write the message" }).click();
  await expect(quote.getByLabel("Your message")).toBeFocused();
}

const noViolations = async (page: Page) => {
  const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(axe.violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`the chat passes axe and looks right in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    // Tall enough that the bar at the bottom covers nothing: axe measures only what is not covered.
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 3000 });
    await page.route("**/api/v1/assistant/stream", (route) => route.fulfill({ json: ANSWER }));
    await checkedCar(page);
    await noViolations(page);
    await page.getByRole("button", { name: /^What does this mean/ }).click();
    await askBox(page).fill("What did the last MOT find?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByTestId("chat-turn").last()).toContainText(ANSWER.summary);
    await page.getByRole("button", { name: "Write a letter" }).click();
    await page.getByRole("button", { name: "The garage", exact: true }).click();
    await answerQuote(page);
    await page.getByText("VAT on a garage quote").click();
    await page.getByRole("button", { name: "Change car" }).click();
    await noViolations(page);
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`rights and the letter in the chat pass axe in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkedCar(page);
    await page.getByRole("button", { name: "Write a letter" }).click();
    await page.getByRole("button", { name: "The dealer or finance company" }).click();
    await answerRights(page);
    const answer = page.locator("h2:focus");
    await expect(answer).toHaveText(/return/i);
    await expect(answer).toBeInViewport({ ratio: 1 });
    await page.getByLabel("Return the car and get back what you have paid").check();
    await page.getByLabel("What is wrong with the car?").fill("The brakes grind.");
    await page.getByLabel("The finance company's name").fill("Sample Finance");
    await page.getByLabel("The dealer's name").fill("Sample Motors");
    await page.getByLabel("Your agreement number").fill("A1");
    await page.getByLabel("Your name").fill("Sam Sample");
    await page.getByRole("button", { name: "Write the letter" }).click();
    await expect(page.getByLabel("Your letter")).toBeFocused();
    await page.setViewportSize({ width: 390, height: 8000 });
    await noViolations(page);
  });
}

for (const [width, height] of [
  [360, 740],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1440, 900],
] as const) {
  test(`every card fits at ${width} x ${height}, with nothing too small to press`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await checkedCar(page);
    await page.getByRole("button", { name: "Garage quote", exact: true }).click();
    await answerQuote(page);
    await page.getByRole("button", { name: "My rights" }).click();
    await answerRights(page);
    for (const size of ["100%", "200%"]) {
      await page.evaluate((fontSize) => {
        document.documentElement.style.fontSize = fontSize;
      }, size);
      expect(
        await page.evaluate(() => {
          const width = document.documentElement.scrollWidth;
          if (width <= window.innerWidth) return [];
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          const wide = [`page ${width}`];
          const range = document.createRange();
          while (walker.nextNode()) {
            range.selectNodeContents(walker.currentNode);
            const { right } = range.getBoundingClientRect();
            if (right > window.innerWidth) wide.push(`${walker.currentNode.textContent} ${right}`);
          }
          return wide;
        }),
        `too wide at ${size}`,
      ).toEqual([]);
    }
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll("main button, main a:not(p a), form button, form input"))
        // A link inside a sentence follows its line. The whole label of a choice can be pressed.
        .map((el) => (el.matches("[type=radio], [type=checkbox]") ? el.closest("label")! : el))
        .map((el) => [el.textContent, el.getBoundingClientRect().height] as const)
        .filter(([, size]) => size > 0 && size < 44),
    );
    expect(small).toEqual([]);
  });
}

test("the first question gets one answer, and a failed one can be tried again", async ({
  page,
}) => {
  let runs = 0;
  await page.route("**/api/v1/assistant/stream", (route) => {
    runs += 1;
    return runs === 1
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: { ...ANSWER, handoff: { ...ANSWER.handoff, toAgentId: "" } } });
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await askBox(page).fill("Can I take a faulty car back?");
  await page.keyboard.press("Enter");

  const turn = page.getByTestId("chat-turn");
  await expect(turn.getByRole("alert")).toBeVisible();
  expect(runs).toBe(1);
  await noViolations(page);
  await turn.getByRole("button", { name: "Try again" }).click();
  await expect(turn).toContainText(ANSWER.summary);
  await expect(turn).toHaveCount(1);
  expect(runs).toBe(2);
  // What people type stays out of the address.
  expect(new URL(page.url()).search).toBe("");
});

test("leaving for the car page and coming back never asks twice or locks the page", async ({
  page,
}) => {
  let runs = 0;
  let answer = () => {};
  await page.route("**/api/v1/assistant/stream", async (route) => {
    runs += 1;
    if (runs === 1) await new Promise<void>((resolve) => (answer = resolve));
    await route.fulfill({ json: ANSWER }).catch(() => {});
  });
  await checkedCar(page);
  await askBox(page).fill("Is this a good buy?");
  await page.keyboard.press("Enter");
  await expect.poll(() => runs).toBe(1);

  const visit = async () => {
    await page.getByRole("link", { name: "Full car page" }).click();
    await expect(page).toHaveURL(/\/cases\/YP17KRI/);
    await page.goBack();
    await expect(page.getByRole("article", { name: "Result for YP17KRI" })).toBeVisible();
  };

  // Leaving while the answer loads keeps the question and offers it again.
  await visit();
  answer();
  const turn = page.getByTestId("chat-turn").last();
  await expect(turn).toContainText("stopped when you left this page");
  await turn.getByRole("button", { name: "Try again" }).click();
  await expect(turn).toContainText(ANSWER.summary);
  expect(runs).toBe(2);

  // Leaving once it is answered asks nothing more, so the next question is the third run.
  await visit();
  await expect(page.getByTestId("chat-turn")).toHaveCount(2);
  await askBox(page).fill("Has it failed before?");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("chat-turn")).toHaveCount(3);
  await expect(page.getByTestId("chat-turn").last()).toContainText(ANSWER.summary);
  expect(runs).toBe(3);
});

for (const [width, height] of [
  [390, 844],
  [1440, 900],
] as const) {
  test(`choices and answers come into view at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const summary = Array.from({ length: 30 }, (_, i) => `Fact ${i + 1} about this car.`).join(
      "\n",
    );
    let runs = 0;
    await page.route("**/api/v1/assistant/stream", async (route) => {
      runs += 1;
      if (runs === 1) return route.fulfill({ json: { ...ANSWER, status: "TopicNeeded" } });
      await answered;
      return route.fulfill({ json: { ...ANSWER, summary } });
    });
    await checkedCar(page);
    await askBox(page).fill("Has it failed before?");
    await page.getByRole("button", { name: "Ask" }).click();

    const choices = page.getByRole("group", { name: "What do you need help with?" });
    await expect(choices).toBeFocused();
    const last = choices.getByRole("button", { name: "Write a letter" });
    await expect(last).toBeInViewport({ ratio: 1 });
    // The bar at the bottom must not lie over the last choice.
    const bar = (await page
      .getByRole("button", { name: "Garage quote", exact: true })
      .boundingBox())!;
    const choice = (await last.boundingBox())!;
    expect(choice.y + choice.height).toBeLessThan(bar.y);

    // The wait shows first, then the start of the answer, even when the answer is long.
    await choices.getByRole("button", { name: "Car history and MOT" }).click();
    const turn = page.getByTestId("chat-turn").last();
    const question = turn.getByText("Has it failed before?");
    await expect(page.getByTestId("chat-waiting")).toBeInViewport({ ratio: 1 });
    answer();
    await expect(turn).toContainText("Fact 30 about this car.");
    await expect(question).toBeInViewport({ ratio: 1 });
    await expect(turn.getByRole("heading")).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => (await question.boundingBox())!.y).toBeLessThan(150);
  });
}

test("a check typed in the question box shows its progress and its problem", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await checkedCar(page);
  let answer: () => void = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.unroute("**/api/v1/vehicles/audit");
  await page.route("**/api/v1/vehicles/audit", async (route) => {
    await answered;
    return route.fulfill({ status: 503 });
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await askBox(page).fill("LD21 VWI");
  await page.keyboard.press("Enter");
  const progress = page.getByText("Checking the records for LD21VWI...").last();
  await expect(progress).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => window.scrollTo(0, 0));
  answer();
  await expect(page.getByRole("main").getByRole("alert")).toBeInViewport({ ratio: 1 });
});

test("going back up a quote with the keyboard keeps each field clear of the bars", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await checkedCar(page);
  await page.getByRole("button", { name: "Garage quote", exact: true }).click();
  await answerQuote(page);
  const covered: string[] = [];
  let reached = false;
  for (let step = 0; step < 30 && !reached; step += 1) {
    await page.keyboard.press("Shift+Tab");
    const { name, top, bottom, isPlate, isBig } = await page.evaluate(async () => {
      // Safari scrolls to a field after the key press, on a later frame.
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      const field = document.activeElement!;
      const box = field.getBoundingClientRect();
      const at = (y: number) => {
        const hit = document.elementFromPoint(box.left + box.width / 2, y);
        return hit !== null && (field.contains(hit) || hit.contains(field));
      };
      return {
        name: `${field.tagName} ${field.id} ${field.textContent.slice(0, 40)}`,
        top: at(box.top + 2),
        bottom: at(box.bottom - 2),
        isPlate: field.id.endsWith("-plate"),
        isBig: box.height > 300,
      };
    });
    if (!top || (!bottom && !isBig)) covered.push(name);
    reached = isPlate;
  }
  expect(reached).toBe(true);
  expect(covered).toEqual([]);
});
