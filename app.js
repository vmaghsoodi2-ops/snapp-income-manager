
function init() {
  bindEvents();

  if ($("expenseDate")) {
    $("expenseDate").value = today();
  }

  renderAll();

  if (db.activeShift) {
    gpsDistance = number(db.activeShift.distance);
    movingSeconds = number(db.activeShift.movingSeconds);

    showMessage("شیفت قبلی باز است؛ GPS برای ادامه فعال می‌شود.");

    renderShiftStatus();
    startGPS();
    startTimer();
  }
}

document.addEventListener("DOMContentLoaded", init);
