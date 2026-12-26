using System.Globalization;
using System.Text.Json;
using Kerbscope.Core.Models;
using Kerbscope.Core.Verifiers;
using Kerbscope.Infrastructure.Providers;
using static System.FormattableString;

namespace Kerbscope.UnitTests;

public sealed class JevVerifiersTests
{
    [Fact]
    public async Task CleanFiestaPassesUlezWithZeroClocking()
    {
        var provider = new MockVehicleDataProvider();
        var vehicle = await provider.LookupVehicleAsync("yp17 kri");
        var mot = await provider.GetMotHistoryAsync("yp17 kri");

        Assert.NotNull(vehicle);
        var report = JevVerifiers.VerifyMileageAndUlez(mot, vehicle.FuelType, vehicle.EuroStatus);

        Assert.True(report.UlezCompliant);
        Assert.False(report.ClockingDetected);
        Assert.Empty(report.ClockingFlags);
        Assert.InRange(report.AverageAnnualMiles, 8000, 10000);
    }

    [Theory]
    [InlineData(0, 0)]
    [InlineData(2, 0)]
    [InlineData(329, 0)]
    [InlineData(330, 1107)]
    public async Task AYearlyMileageNeedsReadingsAlmostAYearApart(int days, int expected)
    {
        var first = (await new MockVehicleDataProvider().GetMotHistoryAsync("yp17 kri"))[0] with
        {
            CompletedAtUtc = null,
            OdometerAvailable = true,
            OdometerMiles = 45_000
        };
        var second = first with { CompletedDate = first.CompletedDate.AddDays(days), OdometerMiles = 46_000 };

        Assert.Equal(expected, JevVerifiers.VerifyMileageAndUlez([first, second], "PETROL", "EURO 6").AverageAnnualMiles);
    }

    [Fact]
    public async Task ClockedEuro5DieselIsFlaggedForBothClockingAndUlez()
    {
        var provider = new MockVehicleDataProvider();
        var vehicle = await provider.LookupVehicleAsync("MK15 CLI");
        var mot = await provider.GetMotHistoryAsync("MK15 CLI");

        Assert.NotNull(vehicle);
        var report = JevVerifiers.VerifyMileageAndUlez(mot, vehicle.FuelType, vehicle.EuroStatus);

        Assert.False(report.UlezCompliant);
        Assert.True(report.ClockingDetected);
        Assert.Single(report.ClockingFlags);
    }

    [Fact]
    public void QuoteMathVerifiesTwentyPercentVatAndUnmatchedSavings()
    {
        var items = new List<QuoteLineItem>
        {
            new("Front brake discs and pads", 220m, true),
            new("Nearside front suspension bush", 195m, true),
            new("Brake fluid and coolant flush", 285m, false)
        };

        var report = JevVerifiers.VerifyQuoteMath(items);

        Assert.Equal(700m, report.SubtotalExVatGbp);
        Assert.Equal(140m, report.VatAmountGbp);
        Assert.Equal(840m, report.TotalIncVatGbp);
        Assert.Equal(285m, report.UnmatchedExVatGbp);
        Assert.Equal(342m, report.PotentialSavingsIncVatGbp);
    }

    [Fact]
    public void CraEligibilityAllowsThirtyDayRejectWithPcpJointLiability()
    {
        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 11, 26),
            new DateOnly(2026, 12, 14),
            SellerType.Dealer,
            PaymentMethod.PcpFinance,
            today: new DateOnly(2026, 12, 14));

        Assert.Equal(CraTier.ShortTermRightToReject, report.Tier);
        Assert.Equal(18, report.DaysSincePurchase);
        Assert.Equal(12, report.DaysRemainingInCurrentWindow);
        Assert.Equal(CreditCardLiability.NotCreditCard, report.CreditCardLiability);
        Assert.Contains("pauses", report.Summary, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void CraEligibilityCountsThirtyDayWindowToTodayOnDaysZeroThirtyAndThirtyOne()
    {
        var purchase = new DateOnly(2026, 12, 1);
        var fault = new DateOnly(2026, 12, 1);

        var dayZero = JevVerifiers.VerifyCraEligibility(
            purchase, fault, SellerType.Dealer, PaymentMethod.Cash, today: new DateOnly(2026, 12, 1));
        Assert.Equal(CraTier.ShortTermRightToReject, dayZero.Tier);
        Assert.Equal(0, dayZero.DaysSincePurchase);
        Assert.Equal(30, dayZero.DaysRemainingInCurrentWindow);

        var dayThirty = JevVerifiers.VerifyCraEligibility(
            purchase, new DateOnly(2026, 12, 10), SellerType.Dealer, PaymentMethod.Cash, today: new DateOnly(2026, 12, 31));
        Assert.Equal(CraTier.ShortTermRightToReject, dayThirty.Tier);
        Assert.Equal(30, dayThirty.DaysSincePurchase);
        Assert.Equal(0, dayThirty.DaysRemainingInCurrentWindow);
        Assert.Contains("ends today", dayThirty.Summary, StringComparison.OrdinalIgnoreCase);

        var dayThirtyOne = JevVerifiers.VerifyCraEligibility(
            purchase, new DateOnly(2026, 12, 10), SellerType.Dealer, PaymentMethod.Cash, today: new DateOnly(2027, 1, 1));
        Assert.Equal(CraTier.SixMonthRepairOrReplace, dayThirtyOne.Tier);
        Assert.Equal(31, dayThirtyOne.DaysSincePurchase);
        Assert.Contains("window ended on 2026-12-31", dayThirtyOne.Summary, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("unless you already rejected", dayThirtyOne.Summary, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("pauses during a repair", dayThirtyOne.Summary, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void CraEligibilityOldCaseExpiresThirtyDayWindowButKeepsSixMonthPresumptionFromFaultDate()
    {
        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 1, 1),
            new DateOnly(2026, 1, 10),
            SellerType.Dealer,
            PaymentMethod.Cash,
            today: new DateOnly(2026, 12, 23));

        Assert.Equal(CraTier.SixMonthRepairOrReplace, report.Tier);
        Assert.Equal(356, report.DaysSincePurchase);
        Assert.Equal(0, report.DaysRemainingInCurrentWindow);
        Assert.DoesNotContain("21 days remaining", report.Summary, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("window ended on 2026-01-31", report.Summary, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("presumed present at sale", report.Summary, StringComparison.OrdinalIgnoreCase);
    }

    private sealed class FixedClock(DateTimeOffset utcNow) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => utcNow;
    }

    [Fact]
    public void CraEligibilityUsesUkLondonDateAtBstMidnightBoundary()
    {
        // 2026-05-31T23:30:00Z is 2026-06-01 00:30 BST in Europe/London (day 31 after 2026-05-01).
        var bstClock = new FixedClock(new DateTimeOffset(2026, 5, 31, 23, 30, 0, TimeSpan.Zero));
        var ukToday = JevVerifiers.GetUkToday(bstClock);

        Assert.Equal(new DateOnly(2026, 6, 1), ukToday);

        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 5, 1),
            new DateOnly(2026, 5, 10),
            SellerType.Dealer,
            PaymentMethod.Cash,
            ukToday);

        Assert.Equal(CraTier.SixMonthRepairOrReplace, report.Tier);
        Assert.Equal(31, report.DaysSincePurchase);
        Assert.Contains("window ended on 2026-05-31", report.Summary, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void CraEligibilityStrictlyExcludesPrivateSales()
    {
        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 12, 1),
            new DateOnly(2026, 12, 10),
            SellerType.Private,
            PaymentMethod.Cash,
            today: new DateOnly(2026, 12, 10));

        Assert.Equal(CraTier.PrivateSaleExcluded, report.Tier);
        Assert.Contains("do not apply to a private sale (s.2 and s.3)", report.Summary, StringComparison.Ordinal);
        Assert.Null(report.CreditCardLiability);
    }

    [Theory]
    [InlineData("100.00", CreditCardLiability.OutsideLimits)]
    [InlineData("100.01", CreditCardLiability.Applies)]
    [InlineData("30000.00", CreditCardLiability.Applies)]
    [InlineData("30000.01", CreditCardLiability.OutsideLimits)]
    [InlineData(null, CreditCardLiability.DependsOnPrice)]
    public void CraEligibilityAppliesTheSection75CashPriceLimits(string? cashPrice, CreditCardLiability expected)
    {
        decimal? price = cashPrice is null ? null : decimal.Parse(cashPrice, CultureInfo.InvariantCulture);

        // Every dealer tier carries the same state: inside 30 days, inside six months and beyond.
        foreach (var today in new[] { new DateOnly(2026, 1, 20), new DateOnly(2026, 3, 1), new DateOnly(2026, 12, 1) })
        {
            var report = JevVerifiers.VerifyCraEligibility(
                new DateOnly(2026, 1, 1), today, SellerType.Dealer, PaymentMethod.CreditCard, today, price);

            Assert.Equal(expected, report.CreditCardLiability);
        }
    }

    [Theory]
    [InlineData(PaymentMethod.Cash)]
    [InlineData(PaymentMethod.HpFinance)]
    [InlineData(PaymentMethod.PcpFinance)]
    public void CraEligibilityClaimsNoCreditCardLiabilityForOtherPayments(PaymentMethod payment)
    {
        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 10), SellerType.Dealer, payment,
            new DateOnly(2026, 12, 10), 5000m);

        Assert.Equal(CreditCardLiability.NotCreditCard, report.CreditCardLiability);
    }

    [Fact]
    public void CraEligibilityNeverRaisesCreditCardLiabilityForAPrivateSale()
    {
        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 10), SellerType.Private, PaymentMethod.CreditCard,
            new DateOnly(2026, 12, 10), 5000m);

        Assert.Null(report.CreditCardLiability);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-1")]
    public void CraEligibilityRejectsACashPriceThatIsNotPositive(string cashPrice) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 10), SellerType.Dealer, PaymentMethod.CreditCard,
            new DateOnly(2026, 12, 10), decimal.Parse(cashPrice, CultureInfo.InvariantCulture)));

    [Theory]
    [InlineData("PETROL", "EURO 6", UlezStatus.Compliant)]
    [InlineData("PETROL", "EURO 3", UlezStatus.NotCompliant)]
    [InlineData("DIESEL", "EURO 5", UlezStatus.NotCompliant)]
    [InlineData("ELECTRICITY", "Unknown", UlezStatus.Compliant)]
    [InlineData("PETROL", "Unknown", UlezStatus.Unknown)]
    [InlineData("DIESEL", "", UlezStatus.Unknown)]
    [InlineData("UNKNOWN", "EURO 5", UlezStatus.Unknown)]
    [InlineData("", "EURO 4", UlezStatus.Unknown)]
    [InlineData("HYBRID ELECTRIC", "EURO 5", UlezStatus.Unknown)]
    [InlineData("OTHER", "EURO 6", UlezStatus.Compliant)]
    [InlineData("HYBRID ELECTRIC", "EURO 6", UlezStatus.Compliant)]
    [InlineData("UNKNOWN", "EURO 3", UlezStatus.NotCompliant)]
    [InlineData("PETROL/ELECTRIC", "EURO 5", UlezStatus.Compliant)]
    [InlineData("ELECTRIC DIESEL", "EURO 5", UlezStatus.NotCompliant)]
    public void UlezHasThreeStates(string fuel, string euro, UlezStatus expected)
    {
        var report = JevVerifiers.VerifyMileageAndUlez([], fuel, euro);

        Assert.Equal(expected, report.UlezStatus);
        Assert.Equal(expected == UlezStatus.Compliant, report.UlezCompliant);
    }

    [Theory]
    [InlineData("PETROL", "2006-12", UlezStatus.Unknown)]
    [InlineData("PETROL", "2007-01", UlezStatus.ProbablyCompliant)]
    [InlineData("DIESEL", "2014-08", UlezStatus.ProbablyNotCompliant)]
    [InlineData("DIESEL", "2014-09", UlezStatus.Unknown)]
    [InlineData("DIESEL", "2016-02", UlezStatus.Unknown)]
    [InlineData("DIESEL", "2016-03", UlezStatus.ProbablyCompliant)]
    [InlineData("HYBRID ELECTRIC", "2017-05", UlezStatus.Unknown)]
    [InlineData("GAS", "2017-05", UlezStatus.Unknown)]
    [InlineData("PETROL", null, UlezStatus.Unknown)]
    [InlineData("PETROL", "2017", UlezStatus.Unknown)]
    [InlineData("ELECTRICITY", "2012-05", UlezStatus.Compliant)]
    public void WithoutAEuroStatusTheAgeOfACarGivesAnEstimate(string fuel, string? registered, UlezStatus expected)
    {
        var report = JevVerifiers.VerifyMileageAndUlez([], Car(fuel, "Unknown", registered));

        Assert.Equal(expected, report.UlezStatus);
        Assert.Equal(expected == UlezStatus.Compliant, report.UlezCompliant);
    }

    [Fact]
    public void AnEstimateSaysThatItIsOne()
    {
        Assert.Equal("Probably meets the ULEZ standard, based on its age. Check with TfL.", JevVerifiers.VerifyMileageAndUlez([], Car("PETROL", "", "2013-09")).UlezReason);
        Assert.Equal("Probably does not meet the ULEZ standard, based on its age. Check with TfL.", JevVerifiers.VerifyMileageAndUlez([], Car("DIESEL", "", "2013-09")).UlezReason);
    }

    [Theory]
    [InlineData("EURO 5", UlezStatus.NotCompliant)]
    [InlineData("EURO 6", UlezStatus.Compliant)]
    public void ARecordedEuroStatusAlwaysWinsOverTheAge(string euro, UlezStatus expected) =>
        Assert.Equal(expected, JevVerifiers.VerifyMileageAndUlez([], Car("DIESEL", euro, "2017-05")).UlezStatus);

    // TfL's dates are for cars.
    [Theory]
    [InlineData("N1", "unknown", "Unknown")]
    [InlineData("M2", "unknown", "Unknown")]
    [InlineData(null, "van", "Unknown")]
    [InlineData(null, "unknown", "TRANSIT")]
    [InlineData(null, "unknown", "DAILY")]
    [InlineData(null, "unknown", "CBR600")]
    [InlineData(null, "unknown", "Unknown")]
    [InlineData("M1", "unknown", "TRANSIT")]
    public void NothingIsEstimatedUnlessItIsACar(string? typeApproval, string archetype, string model)
    {
        var van = Car("DIESEL", "Unknown", "2013-09") with { TypeApproval = typeApproval, BodyArchetype = archetype, Model = model };

        Assert.Equal(UlezStatus.Unknown, JevVerifiers.VerifyMileageAndUlez([], van).UlezStatus);
    }

    [Theory]
    [InlineData(null, "FOCUS")]
    [InlineData("M1", "Unknown")]
    public void AKnownCarModelOrACarCodeIsEnoughForAnEstimate(string? typeApproval, string model) =>
        Assert.Equal(
            UlezStatus.ProbablyNotCompliant,
            JevVerifiers.VerifyMileageAndUlez([], Car("DIESEL", "Unknown", "2013-09") with { TypeApproval = typeApproval, Model = model }).UlezStatus);

    private static DvlaVehicleRecord Car(string fuel, string euro, string? registered) => new(
        "AB12CDE", "FORD", "FOCUS", 2013, "BLUE", fuel, 1598, 120, euro, "Taxed", "Valid", "hatchback",
        MonthOfFirstRegistration: registered, TypeApproval: "M1");

    [Theory]
    [InlineData("GAS", "DVLA records the fuel as GAS, so")]
    [InlineData("HYBRID ELECTRIC", "DVLA records the fuel as HYBRID ELECTRIC, so")]
    [InlineData("UNKNOWN", "The fuel type is not recorded by DVLA, so")]
    [InlineData("", "The fuel type is not recorded by DVLA, so")]
    public void AnUnknownUlezStatusSaysWhatDvlaRecordsForTheFuel(string fuel, string start) =>
        Assert.StartsWith(start, JevVerifiers.VerifyMileageAndUlez([], fuel, "EURO 5").UlezReason, StringComparison.Ordinal);

    [Fact]
    public void AReportSavedWithoutAUlezStatusIsNeverReadAsAPass()
    {
        const string saved = """{"UlezCompliant":false,"UlezReason":"r","ClockingDetected":false,"ClockingFlags":[],"AverageAnnualMiles":0}""";

        Assert.False(JsonSerializer.Deserialize<MileageAndUlezReport>(saved)!.UlezCompliant);
    }

    [Fact]
    public void UlezStatusIsSerialisedAsItsName()
    {
        var json = JsonSerializer.Serialize(JevVerifiers.VerifyMileageAndUlez([], "PETROL", "Unknown"));

        Assert.Contains("\"UlezStatus\":\"Unknown\"", json, StringComparison.Ordinal);
        Assert.Contains("\"UlezCompliant\":false", json, StringComparison.Ordinal);
    }

    [Fact]
    public void CraEligibilityUsesSixCalendarMonthsNotFixed180Days()
    {
        // May 1 to Oct 30 is 182 days, still inside the 6 calendar months, which end on Oct 31.
        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 5, 1),
            new DateOnly(2026, 10, 30),
            SellerType.Dealer,
            PaymentMethod.Cash,
            today: new DateOnly(2026, 10, 30));

        Assert.Equal(CraTier.SixMonthRepairOrReplace, report.Tier);
        Assert.Equal(182, report.DaysSincePurchase);
        Assert.Equal(1, report.DaysRemainingInCurrentWindow);
        Assert.Contains("1 day remaining", report.Summary, StringComparison.Ordinal);
    }

    [Fact]
    public void CraEligibilityHandlesMonthEndAndLeapYearBoundaries()
    {
        // Aug 31, 2023 + 6 calendar months = Feb 29, 2024 (leap year).
        var onBoundary = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2023, 8, 31),
            new DateOnly(2024, 2, 29),
            SellerType.Dealer,
            PaymentMethod.Cash,
            today: new DateOnly(2024, 2, 29));
        Assert.Equal(CraTier.SixMonthRepairOrReplace, onBoundary.Tier);
        Assert.Equal(0, onBoundary.DaysRemainingInCurrentWindow);

        var pastBoundary = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2023, 8, 31),
            new DateOnly(2024, 3, 1),
            SellerType.Dealer,
            PaymentMethod.Cash,
            today: new DateOnly(2024, 3, 1));
        Assert.Equal(CraTier.BeyondSixMonths, pastBoundary.Tier);
    }

    [Theory]
    // CRA 2015 s.19(14): six months "beginning with the day" of delivery, so delivery day is day one.
    [InlineData("2026-05-01", "2026-10-31")]
    [InlineData("2026-01-10", "2026-07-09")]
    [InlineData("2023-08-29", "2024-02-28")]
    [InlineData("2023-08-30", "2024-02-29")]
    [InlineData("2023-08-31", "2024-02-29")]
    [InlineData("2025-08-31", "2026-02-28")]
    public void CraEligibilitySixMonthsCountsPurchaseDayAsDayOne(string purchase, string lastDay)
    {
        var purchaseDate = DateOnly.Parse(purchase, CultureInfo.InvariantCulture);
        var last = DateOnly.Parse(lastDay, CultureInfo.InvariantCulture);

        var onLastDay = JevVerifiers.VerifyCraEligibility(
            purchaseDate, last, SellerType.Dealer, PaymentMethod.Cash, today: last);
        Assert.Equal(CraTier.SixMonthRepairOrReplace, onLastDay.Tier);
        Assert.Equal(0, onLastDay.DaysRemainingInCurrentWindow);
        Assert.Contains($"ends today, {lastDay}", onLastDay.Summary, StringComparison.Ordinal);
        Assert.Equal(last, onLastDay.LastDayOfSixMonths);
        Assert.Equal(purchaseDate.AddDays(30), onLastDay.LastDayToReject);

        var dayAfter = JevVerifiers.VerifyCraEligibility(
            purchaseDate, last.AddDays(1), SellerType.Dealer, PaymentMethod.Cash, today: last.AddDays(1));
        Assert.Equal(CraTier.BeyondSixMonths, dayAfter.Tier);
        Assert.Contains("or 5 years in Scotland (Prescription and Limitation (Scotland) Act 1973 s.6)", dayAfter.Summary, StringComparison.Ordinal);
        Assert.Equal(last, dayAfter.LastDayOfSixMonths);
    }

    [Fact]
    public void CraEligibilityGivesAPrivateSaleNoDealerDates()
    {
        var report = JevVerifiers.VerifyCraEligibility(
            new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 5), SellerType.Private, PaymentMethod.CreditCard,
            today: new DateOnly(2026, 12, 6));
        Assert.Null(report.LastDayToReject);
        Assert.Null(report.LastDayOfSixMonths);
        Assert.Null(report.CreditCardLiability);
    }

    [Theory]
    [InlineData(SellerType.Dealer)]
    [InlineData(SellerType.Private)]
    public void CraEligibilityRejectsFaultDateAfterToday(SellerType sellerType)
    {
        var error = Assert.Throws<ArgumentOutOfRangeException>(() =>
            JevVerifiers.VerifyCraEligibility(
                new DateOnly(2026, 12, 1),
                new DateOnly(2026, 12, 6),
                sellerType,
                PaymentMethod.Cash,
                today: new DateOnly(2026, 12, 5)));
        Assert.Contains("cannot be in the future", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void CraEligibilityRejectsFaultDateBeforePurchaseDate()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            JevVerifiers.VerifyCraEligibility(
                new DateOnly(2026, 12, 14),
                new DateOnly(2026, 12, 1),
                SellerType.Dealer,
                PaymentMethod.Cash));
    }

    [Fact]
    public void PcpVerifierCalculatesTrueTotalPayable()
    {
        var report = JevVerifiers.VerifyPcpDeal(4000m, 389m, 48, 14200m, 898m);

        Assert.Equal(18672m, report.TotalMonthlyPaymentsGbp);
        Assert.Equal(36872m, report.TrueTotalPayableGbp);
        Assert.Equal(898m, report.OptionalAddOnsGbp);
    }

    [Theory]
    [InlineData("YP17 KRI")]
    [InlineData("LD21 VWI")]
    [InlineData("MK15 CLI")]
    [InlineData("BD18 KMI")]
    [InlineData("SF14 HTI")]
    [InlineData("WN16 VDI")]
    [InlineData("LB20 EVI")]
    public async Task Sample_mot_records_never_pass_a_test_with_a_major_or_dangerous_item(string registration)
    {
        var history = await new MockVehicleDataProvider().GetMotHistoryAsync(registration);

        Assert.NotEmpty(history);
        Assert.DoesNotContain(history, t => t.Result == "PASSED" && t.Defects.Any(d => d.Severity is "MAJOR" or "DANGEROUS"));
    }

    [Theory]
    [InlineData(2025, 4, 5)]
    [InlineData(2026, 3, 13)]
    [InlineData(2026, 3, 14)]
    [InlineData(2026, 12, 24)]
    [InlineData(2031, 6, 19)]
    public async Task Sample_cars_that_say_their_mot_is_valid_always_have_a_current_one(int year, int month, int day)
    {
        var today = new DateOnly(year, month, day);
        var provider = new MockVehicleDataProvider(
            new FixedClock(new DateTimeOffset(today.ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero)));

        foreach (var registration in (string[])["YP17 KRI", "LD21 VWI", "MK15 CLI", "WN16 VDI", "LB20 EVI"])
        {
            var vehicle = await provider.LookupVehicleAsync(registration);
            var latest = (await provider.GetMotHistoryAsync(registration))[^1];

            Assert.Equal("Valid", vehicle!.MotStatus);
            Assert.Equal(latest.ExpiryDate, vehicle.MotExpiryDate);
            Assert.InRange(latest.CompletedDate, today.AddYears(-1), today);
            Assert.True(latest.ExpiryDate >= today);
        }
    }

    [Fact]
    public async Task Sample_mots_change_at_midnight_in_the_uk_not_in_utc()
    {
        // 23:30 in UTC on 15 September is already 16 September in British Summer Time.
        var provider = new MockVehicleDataProvider(
            new FixedClock(new DateTimeOffset(2026, 9, 15, 23, 30, 0, TimeSpan.Zero)));

        Assert.Equal(new DateOnly(2026, 9, 16), (await provider.GetMotHistoryAsync("LB20 EVI"))[^1].CompletedDate);
    }

    [Theory]
    [InlineData(2026, 5, 19)]
    [InlineData(2026, 5, 20)]
    [InlineData(2031, 12, 25)]
    public async Task Sample_cars_without_a_valid_mot_never_gain_one(int year, int month, int day)
    {
        var today = new DateOnly(year, month, day);
        var provider = new MockVehicleDataProvider(
            new FixedClock(new DateTimeOffset(today.ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero)));

        var expired = (await provider.GetMotHistoryAsync("SF14 HTI"))[^1];
        Assert.InRange(expired.ExpiryDate!.Value, today.AddYears(-1).AddDays(-1), today.AddDays(-1));

        var failed = (await provider.GetMotHistoryAsync("BD18 KMI"))[^1];
        Assert.Equal("FAILED", failed.Result);

        var newCar = await provider.LookupVehicleAsync("NK25 ZTI");
        Assert.Equal(Math.Max(2025, year - 2), newCar!.YearOfManufacture);
        Assert.Equal(Invariant($"{newCar.YearOfManufacture}-06"), newCar.MonthOfFirstRegistration);
        var profile = await provider.GetVehicleMotProfileAsync("NK25 ZTI");
        Assert.Empty(profile!.Tests);
    }
}
