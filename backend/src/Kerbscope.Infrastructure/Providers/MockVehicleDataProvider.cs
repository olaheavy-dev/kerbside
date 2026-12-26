using Kerbscope.Core.Interfaces;
using Kerbscope.Core.Models;
using Kerbscope.Core.Verifiers;
using static System.FormattableString;

namespace Kerbscope.Infrastructure.Providers;

/// <summary>
/// Made-up sample cars, one for each kind of answer that the pages give. Their dates move forward by
/// whole years, so the latest MOT is always less than a year old, or one to two years old for
/// <see cref="ExpiredMotKey"/>, however long ago this file was written.
/// Every plate ends in I. A current style number "cannot contain an 'I' or a 'Q'", so no sample can be
/// a real car: https://dvlaregistrations.dvla.gov.uk/help/
/// </summary>
public sealed class MockVehicleDataProvider(TimeProvider? clock = null) : IDvlaVesClient, IDvsaMotClient
{
    private const string ExpiredMotKey = "SF14HTI";
    private const string NewCarKey = "NK25ZTI";

    private readonly TimeProvider _clock = clock ?? TimeProvider.System;

    private static readonly Dictionary<string, DvlaVehicleRecord> Vehicles = new(StringComparer.OrdinalIgnoreCase)
    {
        ["YP17KRI"] = new DvlaVehicleRecord(
            "YP17 KRI", "FORD", "FIESTA ZETEC", 2017, "SILVER", "PETROL",
            998, 99, "EURO 6", "Taxed", "Valid", "hatchback"),
        ["LD21VWI"] = new DvlaVehicleRecord(
            "LD21 VWI", "VOLKSWAGEN", "GOLF LIFE", 2021, "SILVER", "PETROL",
            1498, 121, "EURO 6", "Taxed", "Valid", "hatchback"),
        ["MK15CLI"] = new DvlaVehicleRecord(
            "MK15 CLI", "VAUXHALL", "CORSA", 2015, "BLACK", "DIESEL",
            1248, 100, "EURO 5", "Taxed", "Valid", "hatchback"),
        ["BD18KMI"] = new DvlaVehicleRecord(
            "BD18 KMI", "VAUXHALL", "ASTRA SRI", 2018, "BLUE", "PETROL",
            1399, 128, "EURO 6", "Taxed", "Not valid", "hatchback"),
        [ExpiredMotKey] = new DvlaVehicleRecord(
            "SF14 HTI", "VOLKSWAGEN", "POLO MATCH", 2014, "WHITE", "PETROL",
            1197, 119, "EURO 5", "SORN", "Not valid", "hatchback"),
        // Under three years old, so it has had no MOT. Its year moves with the clock from 2028, when a "25"
        // plate would be too old: the plate then needs changing too.
        [NewCarKey] = new DvlaVehicleRecord(
            "NK25 ZTI", "KIA", "PICANTO", null, "RED", "PETROL",
            998, 110, "EURO 6", "Taxed", "No details held by DVLA", "hatchback", TypeApproval: "M1"),
        ["WN16VDI"] = new DvlaVehicleRecord(
            "WN16 VDI", "FORD", "TRANSIT CUSTOM", 2016, "WHITE", "DIESEL",
            1995, 157, "EURO 6", "Taxed", "Valid", "van"),
        ["LB20EVI"] = new DvlaVehicleRecord(
            "LB20 EVI", "NISSAN", "LEAF", 2020, "GREY", "ELECTRICITY",
            null, 0, "Unknown", "Taxed", "Valid", "hatchback")
    };

    /// <summary>The plates a person can try when no DVLA or DVSA key is set.</summary>
    public static IReadOnlyList<string> SamplePlates { get; } = [.. Vehicles.Values.Select(v => v.RegistrationNumber)];

    private static readonly Dictionary<string, IReadOnlyList<MotTestRecord>> MotHistories = new(StringComparer.OrdinalIgnoreCase)
    {
        ["YP17KRI"] =
        [
            new MotTestRecord("MOT-2023-001", new DateOnly(2023, 3, 9), "PASSED", 36210, []),
            new MotTestRecord("MOT-2024-002", new DateOnly(2024, 3, 11), "PASSED", 45080,
                [new MotDefect("Nearside front suspension arm pin or bush worn but not resulting in excessive movement", "ADVISORY", "front_left_suspension")]),
            new MotTestRecord("MOT-2025-003", new DateOnly(2025, 3, 14), "PASSED", 54120,
                [
                    new MotDefect("Nearside and offside front brake disc worn, pitted or scored, but not seriously weakened", "ADVISORY", "front_left_brake"),
                    new MotDefect("Nearside front suspension arm pin or bush worn but not resulting in excessive movement", "ADVISORY", "front_left_suspension")
                ])
        ],
        ["LD21VWI"] =
        [
            new MotTestRecord("MOT-2024-101", new DateOnly(2024, 4, 2), "PASSED", 14210, []),
            new MotTestRecord("MOT-2025-102", new DateOnly(2025, 4, 5), "PASSED", 26890, [])
        ],
        ["MK15CLI"] =
        [
            new MotTestRecord("MOT-2023-201", new DateOnly(2023, 6, 12), "PASSED", 82400, []),
            // A major item is always a fail, so the pass is a retest after the repair.
            new MotTestRecord("MOT-2024-202", new DateOnly(2024, 6, 18), "FAILED", 58900,
                [new MotDefect("Nearside rear sill corroded within 30cm of suspension mounting", "MAJOR", "chassis_underbody")]),
            new MotTestRecord("MOT-2024-203", new DateOnly(2024, 6, 20), "PASSED", 58904, [])
        ],
        ["BD18KMI"] =
        [
            new MotTestRecord("MOT-2023-301", new DateOnly(2023, 10, 5), "PASSED", 41200, []),
            new MotTestRecord("MOT-2024-302", new DateOnly(2024, 10, 9), "FAILED", 50310,
                [
                    new MotDefect("Offside front brake hose damaged and likely to fail", "DANGEROUS", "front_right_brake"),
                    new MotDefect("Nearside rear tyre tread depth below requirements of 1.6mm", "MAJOR", "rear_left_tyre")
                ])
        ],
        [ExpiredMotKey] =
        [
            new MotTestRecord("MOT-2023-401", new DateOnly(2023, 5, 17), "PASSED", 61040, []),
            new MotTestRecord("MOT-2024-402", new DateOnly(2024, 5, 20), "PASSED", 66480, [])
        ],
        ["WN16VDI"] =
        [
            new MotTestRecord("MOT-2023-501", new DateOnly(2023, 2, 8), "PASSED", 88200, []),
            new MotTestRecord("MOT-2024-502", new DateOnly(2024, 2, 12), "PASSED", 101750,
                [new MotDefect("Offside rear tyre worn close to legal limit", "ADVISORY", "rear_right_tyre")])
        ],
        ["LB20EVI"] =
        [
            new MotTestRecord("MOT-2023-601", new DateOnly(2023, 9, 14), "PASSED", 24600, []),
            new MotTestRecord("MOT-2024-602", new DateOnly(2024, 9, 16), "PASSED", 32150, [])
        ]
    };

    public Task<DvlaVehicleRecord?> LookupVehicleAsync(string registrationNumber, CancellationToken ct = default)
    {
        var key = JevVerifiers.NormaliseRegistration(registrationNumber);
        var vehicle = Vehicles.GetValueOrDefault(key);
        var newCarYear = Math.Max(2025, JevVerifiers.GetUkToday(_clock).Year - 2);
        return Task.FromResult(vehicle is null
            ? null
            : vehicle with
            {
                YearOfManufacture = key == NewCarKey ? newCarYear : vehicle.YearOfManufacture,
                MonthOfFirstRegistration = key == NewCarKey ? Invariant($"{newCarYear}-06") : null,
                MotExpiryDate = CurrentHistory(key) is [.., var latest] ? latest.ExpiryDate : null
            });
    }

    public Task<IReadOnlyList<MotTestRecord>> GetMotHistoryAsync(string registrationNumber, CancellationToken ct = default)
    {
        var key = JevVerifiers.NormaliseRegistration(registrationNumber);
        return Task.FromResult(CurrentHistory(key));
    }

    /// <summary>A new car has a profile with no tests, which is not the same as a history nobody could read.</summary>
    public Task<DvsaMotProfile?> GetVehicleMotProfileAsync(string registrationNumber, CancellationToken ct = default)
    {
        var key = JevVerifiers.NormaliseRegistration(registrationNumber);
        return Task.FromResult(Vehicles.TryGetValue(key, out var vehicle)
            ? new DvsaMotProfile(vehicle.RegistrationNumber, vehicle.Make, vehicle.Model, CurrentHistory(key))
            : null);
    }

    private IReadOnlyList<MotTestRecord> CurrentHistory(string key)
    {
        if (!MotHistories.TryGetValue(key, out var history) || history.Count == 0) return [];

        var today = JevVerifiers.GetUkToday(_clock);
        var latest = history[^1].CompletedDate;
        var years = Math.Max(0, today.Year - latest.Year);
        if (years > 0 && latest.AddYears(years) > today) years--;
        if (key == ExpiredMotKey) years--;

        return
        [
            .. history.Select(test =>
            {
                var completed = test.CompletedDate.AddYears(years);
                return test with
                {
                    CompletedDate = completed,
                    ExpiryDate = test.Result == "PASSED" ? completed.AddYears(1).AddDays(-1) : null
                };
            })
        ];
    }
}
