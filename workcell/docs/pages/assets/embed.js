// Inside the web app's Developer page, whose own bar stands in for the header's title, which anvil.css then hides.
if (window.self !== window.top) document.documentElement.classList.add('anvil-embedded')
