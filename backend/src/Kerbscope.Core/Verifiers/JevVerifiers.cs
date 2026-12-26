using System.Globalization;
using Kerbscope.Core.Models;
using static System.FormattableString;

namespace Kerbscope.Core.Verifiers;

public static class JevVerifiers
{
    public const decimal UkVatRate = 0.20m;

    public const string CashPriceMessage = "Cash price must be greater than zero.";

    public const string PrivateSaleExplanation =
        "The Consumer Rights Act 2015 covers purchases from a trader, so its remedies do not apply to a private sale (s.2 and s.3). Someone who sells vehicles as a business is a trader, even if they call the sale private. Citizens Advice can explain what other options you have.";

    private static readonly TimeZoneInfo UkTimeZone = ResolveUkTimeZone();

    private static TimeZoneInfo ResolveUkTimeZone()
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById("Europe/London");
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.FindSystemTimeZoneById("GMT Standard Time");
        }
    }

    public static DateOnly GetUkToday(TimeProvider? timeProvider = null)
    {
        var utcNow = (timeProvider ?? TimeProvider.System).GetUtcNow();
        var ukNow = TimeZoneInfo.ConvertTime(utcNow, UkTimeZone);
        return DateOnly.FromDateTime(ukNow.DateTime);
    }

    public static string NormaliseRegistration(string reg) =>
        new(reg.Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());

    /// <summary>
    /// The same checks for a whole DVLA record. When DVLA gives no Euro status, a car's age gives an
    /// estimate of its ULEZ status.
    /// </summary>
    public static MileageAndUlezReport VerifyMileageAndUlez(
        IReadOnlyList<MotTestRecord> motTests,
        DvlaVehicleRecord vehicle)
    {
        var report = VerifyMileageAndUlez(motTests, vehicle.FuelType, vehicle.EuroStatus);
        return report.UlezStatus == UlezStatus.Unknown &&
               ExtractEuroNumber(vehicle.EuroStatus.Trim().ToUpperInvariant()) == 0 &&
               EstimateUlezFromAge(vehicle) is { } estimate
            ? report with { UlezStatus = estimate.Status, UlezReason = estimate.Reason }
            : report;
    }

    /// <summary>
    /// TfL says that petrol cars that meet the standard are "generally those first registered as new with
    /// the DVLA after 2005", and diesel cars those registered "after September 2015":
    /// https://tfl.gov.uk/modes/driving/ultra-low-emission-zone/cars
    /// The dates here leave a gap around both. An older petrol car stays unknown, because TfL says some
    /// have met the standard since 2001. TfL's dates are for cars, so nothing is estimated for a van or a motorbike.
    /// </summary>
    private static (UlezStatus Status, string Reason)? EstimateUlezFromAge(DvlaVehicleRecord vehicle)
    {
        // M1 is DVLA's code for a car. Without a code, the model must be a car we know.
        var shape = VehicleArchetypeClassifier.Classify(vehicle.Make, vehicle.Model);
        var isCar =
            vehicle.BodyArchetype != "van" && shape != "van" &&
            (string.IsNullOrWhiteSpace(vehicle.TypeApproval)
                ? shape != "unknown"
                : string.Equals(vehicle.TypeApproval.Trim(), "M1", StringComparison.OrdinalIgnoreCase));
        if (!isCar ||
            !DateOnly.TryParseExact(
                vehicle.MonthOfFirstRegistration, "yyyy-MM", CultureInfo.InvariantCulture, DateTimeStyles.None, out var registered))
        {
            return null;
        }

        var fuel = vehicle.FuelType.ToUpperInvariant();
        if (fuel.Contains("DIESEL", StringComparison.Ordinal))
        {
            if (registered >= new DateOnly(2016, 3, 1)) return ProbablyMeets;
            return registered < new DateOnly(2014, 9, 1) ? ProbablyFails : null;
        }

        return fuel.Contains("PETROL", StringComparison.Ordinal) && registered >= new DateOnly(2007, 1, 1)
            ? ProbablyMeets
            : null;
    }

    private static readonly (UlezStatus Status, string Reason) ProbablyMeets =
        (UlezStatus.ProbablyCompliant, "Probably meets the ULEZ standard, based on its age. Check with TfL.");

    private static readonly (UlezStatus Status, string Reason) ProbablyFails =
        (UlezStatus.ProbablyNotCompliant, "Probably does not meet the ULEZ standard, based on its age. Check with TfL.");

    // A fail and a retest days apart say nothing about a year. Two yearly tests can be 11 months apart.
    private const int MinimumDaysForYearlyMileage = 330;

    public static MileageAndUlezReport VerifyMileageAndUlez(
        IReadOnlyList<MotTestRecord> motTests,
        string fuelType,
        string euroStatus)
    {
        var ordered = motTests
            .Where(t => t.OdometerAvailable)
            .OrderBy(t => t.CompletedAtUtc ?? new DateTimeOffset(t.CompletedDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)))
            .ToList();
        var flags = new List<string>();

        for (var i = 1; i < ordered.Count; i++)
        {
            var prev = ordered[i - 1];
            var curr = ordered[i];
            if (curr.OdometerMiles < prev.OdometerMiles)
            {
                flags.Add(
                    Invariant($"Odometer dropped from {prev.OdometerMiles:N0} mi ({prev.CompletedDate:yyyy-MM-dd}) to {curr.OdometerMiles:N0} mi ({curr.CompletedDate:yyyy-MM-dd})."));
            }
        }

        var avgAnnual = 0;
        if (ordered.Count >= 2)
        {
            var days = ordered[^1].CompletedDate.DayNumber - ordered[0].CompletedDate.DayNumber;
            var delta = Math.Max(0, ordered[^1].OdometerMiles - ordered[0].OdometerMiles);
            avgAnnual = days < MinimumDaysForYearlyMileage ? 0 : (int)Math.Round(delta * 365.25 / days);
        }

        var (ulezStatus, ulezReason) = EvaluateUlez(fuelType, euroStatus);
        return new MileageAndUlezReport(ulezStatus, ulezReason, flags.Count > 0, flags, avgAnnual);
    }

    private static (UlezStatus Status, string Reason) EvaluateUlez(string fuelType, string euroStatus)
    {
        var fuel = fuelType.Trim().ToUpperInvariant();
        var euro = euroStatus.Trim().ToUpperInvariant();

        var isPureElectric =
            fuel is "ELECTRICITY" or "ELECTRIC" ||
            (fuel.Contains("ELECTRIC", StringComparison.Ordinal) &&
             !fuel.Contains("HYBRID", StringComparison.Ordinal) &&
             !fuel.Contains("PETROL", StringComparison.Ordinal) &&
             !fuel.Contains("DIESEL", StringComparison.Ordinal) &&
             !fuel.Contains("GAS", StringComparison.Ordinal));

        if (isPureElectric)
        {
            return (UlezStatus.Compliant, "Zero-emission electric vehicle is ULEZ exempt.");
        }

        var euroNum = ExtractEuroNumber(euro);
        if (euroNum == 0)
        {
            return (UlezStatus.Unknown, "Euro emissions status is not recorded by DVLA. Check with TfL.");
        }

        if (fuel.Contains("DIESEL", StringComparison.Ordinal))
        {
            return euroNum >= 6
                ? (UlezStatus.Compliant, $"{euroStatus} diesel meets UK ULEZ standard (Euro 6+).")
                : (UlezStatus.NotCompliant, $"{euroStatus} diesel does not meet UK ULEZ standard (requires Euro 6).");
        }

        if (fuel.Contains("PETROL", StringComparison.Ordinal))
        {
            return euroNum >= 4
                ? (UlezStatus.Compliant, $"{euroStatus} petrol/hybrid meets UK ULEZ standard (Euro 4+).")
                : (UlezStatus.NotCompliant, $"{euroStatus} petrol does not meet UK ULEZ standard (requires Euro 4).");
        }

        // DVLA can record "HYBRID ELECTRIC", another fuel or none at all. Euro 4 and 5 pass on petrol and fail on
        // diesel, so the answer is only known where both standards agree.
        return euroNum switch
        {
            >= 6 => (UlezStatus.Compliant, $"{euroStatus} meets UK ULEZ standard for petrol (Euro 4+) and diesel (Euro 6+)."),
            < 4 => (UlezStatus.NotCompliant, $"{euroStatus} does not meet UK ULEZ standard for petrol (requires Euro 4) or diesel (requires Euro 6)."),
            _ => (UlezStatus.Unknown, $"{(fuel is "" or "UNKNOWN" ? "The fuel type is not recorded by DVLA" : $"DVLA records the fuel as {fuelType.Trim()}")}, so Kerbscope cannot tell whether the petrol (Euro 4+) or diesel (Euro 6+) ULEZ standard applies to a {euroStatus} vehicle. Check with TfL.")
        };
    }

    private static int ExtractEuroNumber(string euro)
    {
        foreach (var ch in euro)
        {
            if (char.IsDigit(ch))
            {
                return ch - '0';
            }
        }
        return 0;
    }

    public static QuoteMathReport VerifyQuoteMath(IReadOnlyList<QuoteLineItem> items, decimal vatRate = UkVatRate)
    {
        var subtotal = items.Sum(i => i.ExVatAmountGbp);
        var vat = Math.Round(subtotal * vatRate, 2, MidpointRounding.AwayFromZero);
        var total = subtotal + vat;
        var unmatchedExVat = items.Where(i => !i.MatchesMotDefect).Sum(i => i.ExVatAmountGbp);
        var savingsIncVat = Math.Round(unmatchedExVat * (1m + vatRate), 2, MidpointRounding.AwayFromZero);

        return new QuoteMathReport(subtotal, vat, total, unmatchedExVat, savingsIncVat);
    }

    /// <summary>Consumer Credit Act 1974 s.75(3)(b): over £100 and not more than £30,000.</summary>
    private static CreditCardLiability AssessCreditCardLiability(PaymentMethod paymentMethod, decimal? cashPriceGbp) =>
        paymentMethod != PaymentMethod.CreditCard ? CreditCardLiability.NotCreditCard
        : cashPriceGbp is not { } price ? CreditCardLiability.DependsOnPrice
        : price is > 100m and <= 30_000m ? CreditCardLiability.Applies
        : CreditCardLiability.OutsideLimits;

    private static string FormatDays(int days) => days == 1 ? "1 day" : $"{days} days";

    /// <summary>
    /// CRA 2015 s.19(14) counts six months "beginning with the day" of delivery, so the period ends the
    /// day before the matching date (1 May runs to 31 October). Where the sixth month has no matching
    /// date (31 August), it ends on that month's last day, which AddMonths already returns.
    /// </summary>
    private static DateOnly LastDayOfSixMonths(DateOnly firstDay)
    {
        var matchingDate = firstDay.AddMonths(6);
        return matchingDate.Day == firstDay.Day ? matchingDate.AddDays(-1) : matchingDate;
    }

    public static CraEligibilityReport VerifyCraEligibility(
        DateOnly purchaseDate,
        DateOnly faultReportedDate,
        SellerType sellerType,
        PaymentMethod paymentMethod,
        DateOnly? today = null,
        decimal? cashPriceGbp = null)
    {
        if (cashPriceGbp <= 0m)
        {
            throw new ArgumentOutOfRangeException(nameof(cashPriceGbp), cashPriceGbp, CashPriceMessage);
        }

        if (faultReportedDate < purchaseDate)
        {
            throw new ArgumentOutOfRangeException(
                nameof(faultReportedDate),
                faultReportedDate,
                "Fault reported date cannot precede the purchase date.");
        }

        var asOfDate = today ?? GetUkToday();
        if (faultReportedDate > asOfDate)
        {
            throw new ArgumentOutOfRangeException(
                nameof(faultReportedDate),
                faultReportedDate,
                "Fault reported date cannot be in the future.");
        }

        var daysSincePurchase = asOfDate.DayNumber - purchaseDate.DayNumber;
        var daysToFault = faultReportedDate.DayNumber - purchaseDate.DayNumber;

        var cardLiability = AssessCreditCardLiability(paymentMethod, cashPriceGbp);

        if (sellerType == SellerType.Private)
        {
            return new CraEligibilityReport(
                CraTier.PrivateSaleExcluded,
                daysSincePurchase,
                0,
                null,
                "Consumer Rights Act 2015 s.2 & s.3 (Trader scope)",
                PrivateSaleExplanation);
        }

        var thirtyDayBoundary = purchaseDate.AddDays(30);
        var sixMonthBoundary = LastDayOfSixMonths(purchaseDate);
        if (daysSincePurchase <= 30)
        {
            var remainingDays = 30 - daysSincePurchase;
            var remainingNote = remainingDays == 0
                ? Invariant($"0 days remaining; window ends today, {thirtyDayBoundary:yyyy-MM-dd}")
                : Invariant($"{FormatDays(remainingDays)} remaining until {thirtyDayBoundary:yyyy-MM-dd}");
            return new CraEligibilityReport(
                CraTier.ShortTermRightToReject,
                daysSincePurchase,
                remainingDays,
                cardLiability,
                "Consumer Rights Act 2015 s.9, s.20 & s.22",
                $"Day {daysSincePurchase} of 30: Short-term right to reject for a full refund is active ({remainingNote}). Under CRA 2015 s.22, the 30-day period pauses while the dealer carries out a repair or replacement.")
            {
                LastDayToReject = thirtyDayBoundary,
                LastDayOfSixMonths = sixMonthBoundary
            };
        }

        if (faultReportedDate <= sixMonthBoundary)
        {
            var daysRemaining = Math.Max(0, sixMonthBoundary.DayNumber - asOfDate.DayNumber);
            var windowNote = daysRemaining > 0
                ? Invariant($"ends {sixMonthBoundary:yyyy-MM-dd}, {FormatDays(daysRemaining)} remaining")
                : asOfDate == sixMonthBoundary
                ? Invariant($"ends today, {sixMonthBoundary:yyyy-MM-dd}")
                : Invariant($"6-month presumption period ended {sixMonthBoundary:yyyy-MM-dd}, but applies because the fault was reported on day {daysToFault}");
            return new CraEligibilityReport(
                CraTier.SixMonthRepairOrReplace,
                daysSincePurchase,
                daysRemaining,
                cardLiability,
                "Consumer Rights Act 2015 s.19 & s.23",
                Invariant($"The 30-day short-term right to reject window ended on {thirtyDayBoundary:yyyy-MM-dd} unless you already rejected the vehicle in time (the 30-day period also pauses during a repair under CRA 2015 s.22). Fault reported within 6 calendar months ({windowNote}): fault is presumed present at sale and the dealer must repair or replace at their expense."))
            {
                LastDayToReject = thirtyDayBoundary,
                LastDayOfSixMonths = sixMonthBoundary
            };
        }

        return new CraEligibilityReport(
            CraTier.BeyondSixMonths,
            daysSincePurchase,
            0,
            cardLiability,
            "Consumer Rights Act 2015 s.19(14)",
            Invariant($"The 30-day short-term right to reject window ended on {thirtyDayBoundary:yyyy-MM-dd} unless you already rejected the vehicle in time (the 30-day period also pauses during a repair under CRA 2015 s.22). Fault reported over 6 calendar months since purchase (day {daysToFault}): statutory rights still apply, but the buyer bears the burden of proof. The time limit for court is usually 6 years (Limitation Act 1980 s.5, and in Northern Ireland the Limitation (Northern Ireland) Order 1989 art. 4), or 5 years in Scotland (Prescription and Limitation (Scotland) Act 1973 s.6)."))
        {
            LastDayToReject = thirtyDayBoundary,
            LastDayOfSixMonths = sixMonthBoundary
        };
    }

    public static PcpCostReport VerifyPcpDeal(
        decimal depositGbp,
        decimal monthlyPaymentGbp,
        int termMonths,
        decimal balloonGmfvGbp,
        decimal optionalAddOnsGbp)
    {
        var totalMonthly = monthlyPaymentGbp * termMonths;
        var trueTotal = depositGbp + totalMonthly + balloonGmfvGbp;
        return new PcpCostReport(depositGbp, totalMonthly, balloonGmfvGbp, trueTotal, optionalAddOnsGbp);
    }
}
