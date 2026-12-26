(async function () {
  await Auth.require();
  document.getElementById("create-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const type = document.getElementById("post-type").value;
    const destinations = {
      event: "add-event.html",
      host: "add-host.html",
      place: "add-place.html",
    };
    location.href = destinations[type];
  });
})();
