# Gas Calculator

Works out what the gas will cost for a road trip. This is the web version of Gas Calculator 1.0,
a Windows program from 2012.

- Pick two places and it finds the driving distance and draws the route.
- Pick a car by year, make, model and engine and it fills in the EPA miles per gallon.
- It works out which states the route passes through and fills in the median of today's AAA average
  prices in those states, for the fuel your car takes. You can type over it.
- Every number can be typed by hand, as in the original program.

## Run it

You need Docker with Compose. No API keys are needed. Save
[docker-compose.yml](docker-compose.yml) in a new folder, then in that folder run:

```
docker compose pull
docker compose up -d
```

Open http://localhost:3000. Run the same two commands to update, and `docker compose down` to stop it.

To change the port, or to set a contact address, put a `.env` file next to `docker-compose.yml` (see
[.env.example](.env.example)) and run `docker compose up -d` again.

The image works on 64-bit PCs and 64-bit ARM, such as a Raspberry Pi 4 or an Apple silicon Mac.

## Work on the code

Build the image yourself:

```
docker build -t ghcr.io/xxsmack003xx/gas-calculator:latest .
```

Or run it without Docker (Node.js 22 or newer):

```
npm install
npm start
```

`npm test` runs the tests. They need no internet.

To release a new version, publish a release on GitHub with a new tag such as `v2.0.1`. GitHub Actions
tests it and publishes the image, which takes a few minutes.

## Services it uses

The server needs internet access to reach these. Answers are kept in memory (24 hours for cars, places
and routes, 6 hours for prices) and calls are spaced out, to stay within the services' limits.

| What | Service | Limits |
| --- | --- | --- |
| Gas prices by state | [AAA](https://gasprices.aaa.com/state-gas-price-averages/) | Personal, non-commercial use only, with credit to AAA |
| MPG and US average gas price | [fueleconomy.gov](https://www.fueleconomy.gov/feg/ws/) (US EPA) | US cars, 1984 and newer |
| Place search | [Photon](https://photon.komoot.io) | Free for fair use. Heavy use is slowed or blocked |
| Driving distance | [OSRM demo server](https://map.project-osrm.org/about.html) | At most 1 request per second, no heavy use |
| Map pictures | [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/) | No bulk downloading. The credit on the map must stay visible |

These suit personal use or a small site. None of them promises to stay available. **Before opening the
site to the public, set `CONTACT`** and, if you expect real traffic, move to your own or a paid service.

Places typed into the site are sent to Photon and OSRM to look them up.

AAA has no data service, so the server reads the table on its web page, at most a few times a day, and
keeps it in memory only. [AAA's terms](https://gasprices.aaa.com/about/) allow personal, non-commercial use
with credit to AAA. **If you run this site for a business or for the public, set `AAA_URL` to `off`** or
get AAA's permission. Without AAA prices the site uses the US average from the EPA.

## Settings

Set these as environment variables. `docker-compose.yml` passes `CONTACT`; add others under
`environment` there.

| Name | Default | Use |
| --- | --- | --- |
| `PORT` | `3000` | Port. With Compose this is the port on your computer |
| `CONTACT` | empty | Email or site address sent to the map services |
| `PHOTON_URL` | `https://photon.komoot.io` | Another Photon server |
| `OSRM_URL` | `https://router.project-osrm.org` | Another OSRM server |
| `TILE_URL` | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Another map tile server |
| `TILE_ATTRIBUTION` | OpenStreetMap credit | Credit shown on the map, as HTML |
| `AAA_URL` | AAA's state averages page | Set to `off` to leave AAA prices out |
| `EPA_URL` | `https://www.fueleconomy.gov/ws/rest` | Car data |
| `PHOTON_INTERVAL_MS`, `OSRM_INTERVAL_MS` | `500`, `1000` | Shortest gap between calls. Lower these only for your own server |
| `UPSTREAM_TIMEOUT_MS` | `10000` | How long to wait for a service |

## How the numbers work

The sums are the original ones, shown rounded:

- Tanks of gas = miles / (tank size x MPG). The original called this "Amount of Stops".
- Cost per tank = price x tank size
- Total = tanks of gas x cost per tank

The gas price is the median of the state averages for the states on the route: the middle one, or halfway
between the middle two. Every state counts once, however many miles you drive in it. States where the road
only touches the border, for less than a mile, are left out. States are found with the Census Bureau's
state outlines.

"Stops, starting full" is new. It is the whole number of times you must fill up on the way if you leave
with a full tank.

The EPA does not publish tank sizes, so you type that one. The total does not depend on it.

Electric, hydrogen and natural gas cars are listed, but get no gas cost.

## Files

- `server/` - Express server. `cars.js` talks to the EPA, `maps.js` to Photon and OSRM,
  `aaa.js` to AAA. `states.js` finds the states on a route
- `public/` - the web page. `calc.js` holds the sums
- `test/` - tests
