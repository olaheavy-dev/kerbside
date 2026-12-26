import { expect, test } from "@playwright/test";

// One made-up car for each kind of answer. Their dates move with the clock, so no date is named here.
const CARS = [
  {
    plate: "YP17KRI",
    name: /Ford Fiesta/,
    answer: "Worth a look, but ask about 2 things from the last MOT",
    also: ["When you talk about the price", "MOT is valid"],
  },
  {
    plate: "LD21VWI",
    name: /Volkswagen Golf/,
    answer: "Nothing worrying on its records",
    also: ["No mileage drop found", /^The next MOT is due by /],
  },
  {
    plate: "MK15CLI",
    name: /Vauxhall Corsa/,
    answer: "Walk away unless the seller can explain the mileage",
    also: [
      "The mileage went down",
      "Does not meet the ULEZ standard",
      /^On the failed test on 18 June /,
      "Nearside rear sill corroded within 30cm of suspension mounting",
      /^What was done to the car between the failed MOT on 18 June .* and the pass on 20 June /,
    ],
  },
  {
    plate: "BD18KMI",
    name: /Vauxhall Astra/,
    answer: "Do not buy it until the MOT faults are fixed",
    also: ["Offside front brake hose damaged and likely to fail", "The MOT is not valid"],
  },
  {
    plate: "SF14HTI",
    name: /Volkswagen Polo/,
    answer: "Ask for a new MOT before you buy",
    also: ["The MOT is not valid", "Off the road (SORN)"],
  },
  {
    plate: "NK25ZTI",
    name: /Kia Picanto/,
    answer: "Nothing worrying found, but we could not check everything",
    also: [
      "There are no MOT tests on record for this car.",
      /The first MOT is due in June 20\d\d in England, Scotland and Wales\./,
    ],
  },
  {
    plate: "WN16VDI",
    name: /Ford Transit Custom/,
    answer: "Worth a look, but ask about 1 thing from the last MOT",
    also: ["Shown as: Van", "Offside rear tyre worn close to legal limit"],
  },
  {
    plate: "LB20EVI",
    name: /Nissan Leaf/,
    answer: "Nothing worrying on its records",
    also: ["Zero-emission electric vehicle is ULEZ exempt."],
  },
];

test("every sample car has a journey, and no live service is used", async ({ request }) => {
  const health = await request.get("http://127.0.0.1:5101/health/live");
  expect((await health.json()).providers).toEqual({ dvla: "mock", dvsa: "mock" });

  const assistant = await request.get("http://127.0.0.1:5101/v1/assistant/harness");
  expect((await assistant.json()).llmConfigured).toBe(false);

  const samples = await request.get("/api/v1/vehicles/sample-cars");
  const plates: string[] = (await samples.json()).plates;
  expect(plates.map((plate) => plate.replace(" ", "")).sort()).toEqual(
    CARS.map(({ plate }) => plate).sort(),
  );
});

for (const { plate, name, answer, also } of CARS) {
  test(`${plate}: ${answer}`, async ({ page }) => {
    await page.goto(`/cases/${plate}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(page.getByRole("heading", { name: answer })).toBeVisible();
    await expect(page.getByText("Sample data, not a real car.")).toBeVisible();
    for (const text of also) await expect(page.getByText(text).first()).toBeVisible();

    // The rule for a first MOT is only for a car that has had none.
    await page.getByRole("heading", { name: "Before the next MOT" }).click();
    await expect(page.getByRole("link", { name: "What an MOT checks, on GOV.UK" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "When a car needs its first MOT, on GOV.UK" }),
    ).toHaveCount(plate === "NK25ZTI" ? 1 : 0);
  });
}
