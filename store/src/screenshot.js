const params = new URLSearchParams(location.search)
document.getElementById("caption").textContent = params.get("caption")
document.getElementById("img").src = params.get("img")
