/**
 * Checks if a given year is a leap year (366 days).
 * @param {number} year 
 * @returns {boolean}
 */
const isLeapYear = (year) => {
    return (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
};

/**
 * Gets the number of days in a specific year.
 * @param {number} year 
 * @returns {number}
 */
const getDaysInYear = (year) => {
    return isLeapYear(year) ? 366 : 365;
};

/**
 * Formats a date object to a YYYY-MM-DD string without timezone offsets.
 * @param {Date} date 
 * @returns {string}
 */
const formatDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

/**
 * Calculates daily simple interest on a shifting balance.
 * 
 * @param {Array} transactions - Array of transaction objects {date, amount, type}.
 * @param {number} interestRate - Annual interest rate (default 0.14 for 14%).
 * @param {Date} currentDate - The end date for calculation (default is today).
 * @returns {Array} - Daily chronological ledger.
 */
function calculateLedger(transactions, interestRate = 0.14, currentDate = new Date(), agreementStartDate = null) {
    if (!transactions || transactions.length === 0) {
        return [];
    }

    // Sort transactions by date ascending, then ID ascending
    const sortedTransactions = [...transactions].sort((a, b) => {
        const dateA = new Date(a.date);
        const dateB = new Date(b.date);
        if (dateA.getTime() !== dateB.getTime()) {
            return dateA - dateB;
        }
        if (a.id && b.id && typeof a.id === 'number' && typeof b.id === 'number') {
            return a.id - b.id;
        }
        return 0;
    });
    
    let currentPrincipal = 0;
    let cumulativeInterest = 0;

    // Helper to apply transaction with cross-allocation rules
    function applyTransaction(tx) {
        const amountVal = Number(tx.amount);
        if (tx.type === 'disbursement') {
            currentPrincipal += amountVal;
        } else if (tx.type === 'repayment') {
            if (currentPrincipal >= amountVal) {
                currentPrincipal -= amountVal;
            } else {
                // Excess repayment goes to reduce interest
                const excess = amountVal - currentPrincipal;
                currentPrincipal = 0;
                cumulativeInterest -= excess;
            }
        } else if (tx.type === 'interest_payment') {
            if (cumulativeInterest >= amountVal) {
                cumulativeInterest -= amountVal;
            } else {
                // Excess interest payment goes to reduce principal
                const excess = amountVal - cumulativeInterest;
                cumulativeInterest = 0;
                currentPrincipal -= excess;
            }
        }
    }
    
    // Group transactions by formatted date string to handle multiple transactions per day cleanly
    const transactionsByDate = {};
    sortedTransactions.forEach(tx => {
        const dateStr = formatDate(new Date(tx.date));
        if (!transactionsByDate[dateStr]) {
            transactionsByDate[dateStr] = [];
        }
        transactionsByDate[dateStr].push(tx);
    });

    // Start iterating from the first transaction's date (or agreement start date if provided)
    let startDate = new Date(sortedTransactions[0].date);
    if (agreementStartDate) {
        const parsedStart = new Date(agreementStartDate);
        if (!isNaN(parsedStart.getTime())) {
            startDate = parsedStart;
        }
    }
    
    // Reset time parts to midnight to ensure perfect daily iteration and avoid timezone issues
    startDate.setHours(0, 0, 0, 0);
    currentDate.setHours(0, 0, 0, 0);

    // Pre-process any transactions strictly before the start date to baseline principal and interest
    sortedTransactions.forEach(tx => {
        const txDate = new Date(tx.date);
        txDate.setHours(0, 0, 0, 0);
        if (txDate < startDate) {
            applyTransaction(tx);
        }
    });

    const ledger = [];
    const iterationDate = new Date(startDate);

    while (iterationDate <= currentDate) {
        const dateStr = formatDate(iterationDate);
        const year = iterationDate.getFullYear();
        const daysInYear = getDaysInYear(year);

        // Apply any transactions for the current day
        if (transactionsByDate[dateStr]) {
            transactionsByDate[dateStr].forEach(tx => {
                applyTransaction(tx);
            });
        }

        // Calculate daily interest
        // Daily Interest = (Outstanding Principal * interestRate) / Days_In_Year
        // Principal shouldn't typically be negative for interest calculation. 
        // If it is, interest is 0.
        const interestBearingPrincipal = Math.max(0, currentPrincipal);
        const dailyInterest = (interestBearingPrincipal * interestRate) / daysInYear;
        
        cumulativeInterest += dailyInterest;
        const totalOutstandingLiability = currentPrincipal + cumulativeInterest;

        ledger.push({
            date: dateStr,
            basePrincipal: parseFloat(currentPrincipal.toFixed(2)),
            dailyInterestAccrued: parseFloat(dailyInterest.toFixed(6)), // higher precision for daily amounts
            cumulativeInterestAccrued: parseFloat(cumulativeInterest.toFixed(2)),
            totalOutstandingLiability: parseFloat(totalOutstandingLiability.toFixed(2))
        });

        // Move to the next day
        iterationDate.setDate(iterationDate.getDate() + 1);
    }

    return ledger;
}

module.exports = {
    calculateLedger,
    isLeapYear,
    getDaysInYear,
    formatDate
};
